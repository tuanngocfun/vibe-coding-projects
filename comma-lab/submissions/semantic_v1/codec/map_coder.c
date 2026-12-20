/*
 * Deterministic, 100% integer-only C99 adaptive context-mixing range coder
 * for 5-class semantic driving maps (classes 0..4).
 *
 * Guarantees:
 *   - Zero floating-point operations (no float, no double, no <math.h>).
 *   - Strictly causal spatial-temporal contexts in both scan directions.
 *   - Bit-exact identical probabilities between encoder, decoder, and bit_cost.
 *   - Exact 16-bit CDF (TOTAL = 65536, min freq = 1 per class).
 *   - 64-bit carry-safe LZMA-style range coder (range in [2^40, 2^48)).
 */

#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define MC_NUM_CLASSES 5
#define MC_OOB         5u
#define MC_FREQ_TOTAL  65536u
#define MC_RC_MASK     0xFFFFFFFFFFFFULL
#define MC_RC_TOP      (1ULL << 40)
#define MC_RC_FF       0xFF0000000000ULL
#define MC_HEADER_SIZE 20u
#define MC_VERSION     1u
#define MC_NUM_MODELS  7
#define MC_NUM_REGIMES 32
#define MC_P_SHIFT     16u
#define MC_RECIP_SIZE  60200u
#define MC_W_NORM_SUM  256u

#define MC_ERR_OK      0
#define MC_ERR_ARG    -1
#define MC_ERR_HEADER -2
#define MC_ERR_OOM    -3
#define MC_ERR_DATA   -4
#define MC_ERR_VAL    -5

/* Context table sizes (~7.3 MB total, L3-friendly) */
#define T0_SIZE 7776u     /* 6^5: (p1, l1, dl, dr, tp) exact */
#define T1_SIZE 6912u     /* 6^3 * 32: temporal + motion-boundary exact */
#define T2_SIZE 5184u     /* 6^4 * 4: (p1, l1, dl, dr, band) exact spatial */
#define T3_SIZE 65536u    /* hashed extended spatial (p1, l1, dl, dr, p2, l2, band) */
#define T4_SIZE 262144u   /* hashed temporal full cross transition */
#define T5_SIZE 262144u   /* hashed fine boundary / static t-2 context */
#define T6_SIZE 1024u     /* fast local ST+band OR ultra-precise pure-static table */

#define T3_MASK (T3_SIZE - 1u)
#define T4_MASK (T4_SIZE - 1u)
#define T5_MASK (T5_SIZE - 1u)

/* Learning steps and rescale thresholds (sum < max_sum < MC_RECIP_SIZE) */
#define T0_STEP 4u
#define T0_MAX  16384u
#define T1_STEP 6u
#define T1_MAX  32768u
#define T2_STEP 2u
#define T2_MAX  16384u
#define T3_STEP 3u
#define T3_MAX  16384u
#define T4_STEP 4u
#define T4_MAX  32768u
#define T5_STEP 5u
#define T5_MAX  16384u
#define T6_STEP 8u
#define T6_MAX  60000u

static const uint8_t MC_MAGIC[4] = { 'M', 'C', '0', '1' };

static const uint32_t MC_INIT_W[MC_NUM_MODELS] = {
    10240u, /* T0: exact spatial + temporal core */
    12288u, /* T1: temporal + motion-boundary */
    6144u,  /* T2: slow spatial + band */
    6144u,  /* T3: extended spatial 2-back */
    12288u, /* T4: temporal full cross */
    8192u,  /* T5: fine boundary / static t-2 */
    10240u  /* T6: fast local ST / pure-static */
};

static const uint32_t MC_MODEL_STEP[MC_NUM_MODELS] = {
    T0_STEP, T1_STEP, T2_STEP, T3_STEP, T4_STEP, T5_STEP, T6_STEP
};

static const uint32_t MC_MODEL_MAX[MC_NUM_MODELS] = {
    T0_MAX, T1_MAX, T2_MAX, T3_MAX, T4_MAX, T5_MAX, T6_MAX
};

typedef struct {
    uint16_t c[MC_NUM_CLASSES];
    uint16_t sum;
} CtxEntry;

typedef struct {
    CtxEntry *t0;
    CtxEntry *t1;
    CtxEntry *t2;
    CtxEntry *t3;
    CtxEntry *t4;
    CtxEntry *t5;
    CtxEntry *t6;
    uint32_t recip[MC_RECIP_SIZE];
    uint32_t W[MC_NUM_REGIMES][MC_NUM_MODELS];
    uint32_t w_norm[MC_NUM_REGIMES][MC_NUM_MODELS];
} ModelState;

typedef struct {
    uint8_t *buf;
    size_t len;
    size_t cap;
    uint64_t low;
    uint64_t range;
    uint8_t cache;
    uint64_t cache_size;
    int error;
} RangeEnc;

typedef struct {
    const uint8_t *buf;
    size_t len;
    size_t pos;
    uint64_t code;
    uint64_t range;
} RangeDec;

/* ---------- Little-endian header helpers ---------- */

static void write_u16_le(uint8_t *p, uint16_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
}

static void write_u32_le(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
    p[2] = (uint8_t)((v >> 16) & 0xFFu);
    p[3] = (uint8_t)((v >> 24) & 0xFFu);
}

static uint16_t read_u16_le(const uint8_t *p) {
    return (uint16_t)((uint16_t)p[0] | ((uint16_t)p[1] << 8));
}

static uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0]
         | ((uint32_t)p[1] << 8)
         | ((uint32_t)p[2] << 16)
         | ((uint32_t)p[3] << 24);
}

static int check_dims_overflow(int n, int h, int w, size_t *out_total) {
    if (n <= 0 || h <= 0 || w <= 0) {
        return MC_ERR_ARG;
    }
    size_t sn = (size_t)n;
    size_t sh = (size_t)h;
    size_t sw = (size_t)w;
    if (sh > SIZE_MAX / sw) {
        return MC_ERR_ARG;
    }
    size_t hw = sh * sw;
    if (sn > SIZE_MAX / hw) {
        return MC_ERR_ARG;
    }
    *out_total = sn * hw;
    return MC_ERR_OK;
}

/* ---------- Deterministic integer hash ---------- */

static inline uint32_t hash_finalize(uint32_t h) {
    h ^= h >> 16;
    h *= 0x7FEB352Du;
    h ^= h >> 15;
    h *= 0x846CA68Bu;
    h ^= h >> 16;
    return h;
}

static inline uint32_t hash_step(uint32_t h, uint32_t v) {
    return (h ^ v) * 0x01000193u;
}

/* ---------- 64-bit carry-safe LZMA-style range encoder ---------- */

static int rc_enc_init(RangeEnc *enc, size_t init_cap) {
    enc->buf = (uint8_t *)malloc(init_cap);
    if (!enc->buf) {
        return MC_ERR_OOM;
    }
    enc->len = 0;
    enc->cap = init_cap;
    enc->low = 0ULL;
    enc->range = MC_RC_MASK;
    enc->cache = 0u;
    enc->cache_size = 1ULL;
    enc->error = 0;
    return MC_ERR_OK;
}

static inline void rc_put_byte(RangeEnc *enc, uint8_t b) {
    if (enc->error) {
        return;
    }
    if (enc->len >= enc->cap) {
        size_t new_cap = enc->cap * 2u;
        if (new_cap < enc->cap) {
            enc->error = 1;
            return;
        }
        uint8_t *nb = (uint8_t *)realloc(enc->buf, new_cap);
        if (!nb) {
            enc->error = 1;
            return;
        }
        enc->buf = nb;
        enc->cap = new_cap;
    }
    enc->buf[enc->len++] = b;
}

static inline void rc_shift_low(RangeEnc *enc) {
    if ((enc->low & MC_RC_MASK) < MC_RC_FF || (enc->low >> 48) != 0ULL) {
        uint8_t temp = enc->cache;
        uint8_t carry = (uint8_t)(enc->low >> 48);
        do {
            rc_put_byte(enc, (uint8_t)(temp + carry));
            temp = 0xFFu;
        } while (--enc->cache_size != 0ULL);
        enc->cache = (uint8_t)((enc->low >> 40) & 0xFFu);
    }
    enc->cache_size++;
    enc->low = (enc->low & 0xFFFFFFFFFFULL) << 8;
}

static inline void rc_encode_sym(RangeEnc *enc, uint32_t cum, uint32_t freq) {
    uint64_t r = enc->range >> 16;
    enc->low += (uint64_t)cum * r;
    enc->range = (uint64_t)freq * r;
    while (enc->range < MC_RC_TOP) {
        enc->range <<= 8;
        rc_shift_low(enc);
    }
}

static void rc_enc_finish(RangeEnc *enc) {
    for (int i = 0; i < 7; i++) {
        rc_shift_low(enc);
    }
}

/* ---------- 64-bit range decoder ---------- */

static inline uint8_t rc_get_byte(RangeDec *dec) {
    if (dec->pos < dec->len) {
        return dec->buf[dec->pos++];
    }
    return 0u;
}

static int rc_dec_init(RangeDec *dec, const uint8_t *buf, size_t len) {
    if (len < 7u) {
        return MC_ERR_DATA;
    }
    dec->buf = buf;
    dec->len = len;
    dec->pos = 0u;
    dec->code = 0ULL;
    dec->range = MC_RC_MASK;
    for (int i = 0; i < 7; i++) {
        dec->code = ((dec->code << 8) | (uint64_t)rc_get_byte(dec)) & MC_RC_MASK;
    }
    return MC_ERR_OK;
}

static inline int rc_decode_sym(
    RangeDec *dec,
    const uint32_t freq[MC_NUM_CLASSES],
    const uint32_t cum[MC_NUM_CLASSES + 1],
    uint32_t *out_sym
) {
    uint64_t r = dec->range >> 16;
    uint64_t target = dec->code / r;
    if (target >= (uint64_t)MC_FREQ_TOTAL) {
        return MC_ERR_DATA;
    }
    uint32_t s;
    if (target < cum[2]) {
        s = (target < cum[1]) ? 0u : 1u;
    } else if (target < cum[4]) {
        s = (target < cum[3]) ? 2u : 3u;
    } else {
        s = 4u;
    }
    dec->code -= (uint64_t)cum[s] * r;
    dec->range = (uint64_t)freq[s] * r;
    while (dec->range < MC_RC_TOP) {
        dec->range <<= 8;
        dec->code = (dec->code << 8) | (uint64_t)rc_get_byte(dec);
    }
    *out_sym = s;
    return MC_ERR_OK;
}

/* ---------- Model state management ---------- */

static void init_table(CtxEntry *tbl, size_t count) {
    for (size_t i = 0; i < count; i++) {
        tbl[i].c[0] = 1u;
        tbl[i].c[1] = 1u;
        tbl[i].c[2] = 1u;
        tbl[i].c[3] = 1u;
        tbl[i].c[4] = 1u;
        tbl[i].sum = 5u;
    }
}

static void normalize_weights(const uint32_t W[MC_NUM_MODELS], uint32_t w_norm[MC_NUM_MODELS]) {
    uint32_t wsum = 0u;
    for (int m = 0; m < MC_NUM_MODELS; m++) {
        wsum += W[m];
    }
    uint32_t used = 0u;
    int best = 0;
    uint32_t best_w = 0u;
    for (int m = 0; m < MC_NUM_MODELS; m++) {
        uint32_t wn = (uint32_t)(((uint64_t)W[m] * (uint64_t)MC_W_NORM_SUM) / (uint64_t)wsum);
        w_norm[m] = wn;
        used += wn;
        if (wn > best_w) {
            best_w = wn;
            best = m;
        }
    }
    w_norm[best] += (MC_W_NORM_SUM - used);
}

static void model_free(ModelState *ms) {
    free(ms->t0);
    free(ms->t1);
    free(ms->t2);
    free(ms->t3);
    free(ms->t4);
    free(ms->t5);
    free(ms->t6);
    memset(ms, 0, sizeof(*ms));
}

static int model_init(ModelState *ms) {
    memset(ms, 0, sizeof(*ms));
    ms->t0 = (CtxEntry *)malloc(T0_SIZE * sizeof(CtxEntry));
    ms->t1 = (CtxEntry *)malloc(T1_SIZE * sizeof(CtxEntry));
    ms->t2 = (CtxEntry *)malloc(T2_SIZE * sizeof(CtxEntry));
    ms->t3 = (CtxEntry *)malloc(T3_SIZE * sizeof(CtxEntry));
    ms->t4 = (CtxEntry *)malloc(T4_SIZE * sizeof(CtxEntry));
    ms->t5 = (CtxEntry *)malloc(T5_SIZE * sizeof(CtxEntry));
    ms->t6 = (CtxEntry *)malloc(T6_SIZE * sizeof(CtxEntry));
    if (!ms->t0 || !ms->t1 || !ms->t2 || !ms->t3 || !ms->t4 || !ms->t5 || !ms->t6) {
        model_free(ms);
        return MC_ERR_OOM;
    }

    init_table(ms->t0, T0_SIZE);
    init_table(ms->t1, T1_SIZE);
    init_table(ms->t2, T2_SIZE);
    init_table(ms->t3, T3_SIZE);
    init_table(ms->t4, T4_SIZE);
    init_table(ms->t5, T5_SIZE);
    init_table(ms->t6, T6_SIZE);

    ms->recip[0] = 0u;
    for (uint32_t s = 1u; s < MC_RECIP_SIZE; s++) {
        ms->recip[s] = (uint32_t)((1ULL << 32) / (uint64_t)s);
    }

    for (int r = 0; r < MC_NUM_REGIMES; r++) {
        int is_pure = (r >= 16);
        for (int m = 0; m < MC_NUM_MODELS; m++) {
            uint32_t w = MC_INIT_W[m];
            if (is_pure) {
                /* Start pure-static regimes favoring temporal-aware tables over spatial-only */
                if (m == 6) w = 24576u;
                else if (m == 1 || m == 4) w = 14336u;
                else if (m == 2 || m == 3) w = 512u;
            }
            ms->W[r][m] = w;
        }
        normalize_weights(ms->W[r], ms->w_norm[r]);
    }
    return MC_ERR_OK;
}

static inline void ctx_update(CtxEntry *ctx, uint32_t s, uint32_t step, uint32_t max_sum) {
    ctx->c[s] = (uint16_t)(ctx->c[s] + step);
    uint32_t ns = (uint32_t)ctx->sum + step;
    if (ns >= max_sum) {
        uint32_t rsum = 0u;
        for (int k = 0; k < MC_NUM_CLASSES; k++) {
            uint16_t v = (uint16_t)((ctx->c[k] + 1u) >> 1);
            ctx->c[k] = v;
            rsum += v;
        }
        ns = rsum;
    }
    ctx->sum = (uint16_t)ns;
}

static inline void scores_to_freq16(const uint32_t score[MC_NUM_CLASSES], uint32_t freq[MC_NUM_CLASSES], uint32_t cum[MC_NUM_CLASSES + 1]) {
    const uint32_t REM = MC_FREQ_TOTAL - 5u; /* 65531 */
    uint32_t ssum = score[0] + score[1] + score[2] + score[3] + score[4];
    if (ssum == 0u) {
        freq[0] = 13108u;
        freq[1] = 13107u;
        freq[2] = 13107u;
        freq[3] = 13107u;
        freq[4] = 13107u;
    } else {
        uint32_t used = 0u;
        int best = 0;
        uint32_t best_f = 0u;
        for (int k = 0; k < MC_NUM_CLASSES; k++) {
            uint32_t f = 1u + (uint32_t)(((uint64_t)score[k] * (uint64_t)REM) / (uint64_t)ssum);
            freq[k] = f;
            used += f;
            if (f > best_f) {
                best_f = f;
                best = k;
            }
        }
        freq[best] += (MC_FREQ_TOTAL - used);
    }
    cum[0] = 0u;
    cum[1] = freq[0];
    cum[2] = cum[1] + freq[1];
    cum[3] = cum[2] + freq[2];
    cum[4] = cum[3] + freq[3];
    cum[5] = MC_FREQ_TOTAL;
}

static inline void predict_and_mix(
    const ModelState *ms,
    CtxEntry *const ctxs[MC_NUM_MODELS],
    uint32_t regime,
    uint32_t p_out[MC_NUM_MODELS][MC_NUM_CLASSES],
    uint32_t mix_score_out[MC_NUM_CLASSES],
    uint32_t freq[MC_NUM_CLASSES],
    uint32_t cum[MC_NUM_CLASSES + 1]
) {
    const uint32_t *w = ms->w_norm[regime];
    uint32_t score[MC_NUM_CLASSES] = { 0u, 0u, 0u, 0u, 0u };

    for (int m = 0; m < MC_NUM_MODELS; m++) {
        uint32_t wm = w[m];
        const CtxEntry *ctx = ctxs[m];
        uint32_t inv = ms->recip[ctx->sum];
        /* recip[sum] = 2^32 / sum, shift right 16 => probability in [0, 65536] */
        uint32_t p0 = (uint32_t)(((uint64_t)ctx->c[0] * (uint64_t)inv) >> 16);
        uint32_t p1 = (uint32_t)(((uint64_t)ctx->c[1] * (uint64_t)inv) >> 16);
        uint32_t p2 = (uint32_t)(((uint64_t)ctx->c[2] * (uint64_t)inv) >> 16);
        uint32_t p3 = (uint32_t)(((uint64_t)ctx->c[3] * (uint64_t)inv) >> 16);
        uint32_t p4 = (uint32_t)(((uint64_t)ctx->c[4] * (uint64_t)inv) >> 16);

        p_out[m][0] = p0;
        p_out[m][1] = p1;
        p_out[m][2] = p2;
        p_out[m][3] = p3;
        p_out[m][4] = p4;

        score[0] += wm * p0;
        score[1] += wm * p1;
        score[2] += wm * p2;
        score[3] += wm * p3;
        score[4] += wm * p4;
    }

    for (int k = 0; k < MC_NUM_CLASSES; k++) {
        mix_score_out[k] = score[k];
    }
    scores_to_freq16(score, freq, cum);
}

static inline void update_models_and_weights(
    ModelState *ms,
    CtxEntry *const ctxs[MC_NUM_MODELS],
    uint32_t regime,
    const uint32_t p_tab[MC_NUM_MODELS][MC_NUM_CLASSES],
    const uint32_t mix_score[MC_NUM_CLASSES],
    uint32_t s,
    uint32_t is_pure
) {
    /* Pure integer Hedge/log-loss gradient update. */
    uint32_t mix_16 = mix_score[s] >> 8; /* sum(w_norm) == 256 */
    if (mix_16 < 65500u || !is_pure) {
        uint32_t *W = ms->W[regime];
        int32_t denom = (int32_t)mix_16 + 512;
        int64_t scale_denom = (int64_t)denom * 64LL;
        for (int m = 0; m < MC_NUM_MODELS; m++) {
            int32_t diff = (int32_t)p_tab[m][s] - (int32_t)mix_16;
            int64_t delta = ((int64_t)W[m] * (int64_t)diff) / scale_denom;
            int64_t nw = (int64_t)W[m] + delta;
            if (nw < 16LL) {
                nw = 16LL;
            } else if (nw > 524288LL) {
                nw = 524288LL;
            }
            W[m] = (uint32_t)nw;
        }
        normalize_weights(W, ms->w_norm[regime]);
    }

    for (int m = 0; m < MC_NUM_MODELS; m++) {
        ctx_update(ctxs[m], s, MC_MODEL_STEP[m], MC_MODEL_MAX[m]);
    }
}

static inline void lookup_contexts(
    ModelState *ms,
    uint32_t p1, uint32_t l1, uint32_t dl, uint32_t dr,
    uint32_t p2, uint32_t l2,
    uint32_t has_t1,
    uint32_t tp, uint32_t tp_p1, uint32_t tp_l1, uint32_t tp_dn, uint32_t tp_rt,
    uint32_t tp_dl, uint32_t tp_dr,
    uint32_t tp_p2, uint32_t tp_dn2, uint32_t tp_l2, uint32_t tp_rt2,
    uint32_t tpp,
    uint32_t band,
    CtxEntry *out_ctxs[MC_NUM_MODELS],
    uint32_t *out_regime,
    uint32_t *out_is_pure
) {
    uint32_t tp_agree = (has_t1 && tp == tp_p1 && tp == tp_l1) ? 1u : 0u;
    uint32_t bnd = (p1 != l1 || p1 != dl || p1 != dr ||
                    (has_t1 && (tp != tp_dn || tp != tp_rt))) ? 1u : 0u;
    uint32_t p1_chg = (has_t1 && p1 != tp_p1) ? 1u : 0u;
    uint32_t l1_chg = (has_t1 && l1 != tp_l1) ? 1u : 0u;
    uint32_t tpp_eq_tp = (has_t1 && tpp != MC_OOB && tpp == tp) ? 1u : 0u;
    uint32_t pure = (has_t1 && tp < MC_OOB && !bnd && !p1_chg && !l1_chg &&
                     p1 == tp && tp_agree) ? 1u : 0u;
    uint32_t tp_far_eq = (pure && tp_p2 == tp && tp_dn2 == tp &&
                          tp_l2 == tp && tp_rt2 == tp) ? 1u : 0u;
    uint32_t tp_diag_eq = (pure && tp_dl == tp && tp_dr == tp) ? 1u : 0u;

    /* T0: exact (p1, l1, dl, dr, tp) */
    uint32_t idx0 = ((((p1 * 6u + l1) * 6u + dl) * 6u + dr) * 6u) + tp;
    out_ctxs[0] = &ms->t0[idx0];

    /* T1: exact (tp, p1, l1, tp_agree, p1_chg, l1_chg, bnd, tpp_eq_tp) */
    uint32_t st1 = (tp_agree << 4) | (p1_chg << 3) | (l1_chg << 2) | (bnd << 1) | tpp_eq_tp;
    uint32_t idx1 = (((tp * 6u + p1) * 6u + l1) * 32u) + st1;
    out_ctxs[1] = &ms->t1[idx1];

    /* T2: exact spatial (p1, l1, dl, dr, band) */
    uint32_t idx2 = ((((p1 * 6u + l1) * 6u + dl) * 6u + dr) * 4u) + band;
    out_ctxs[2] = &ms->t2[idx2];

    /* T3: hashed extended spatial (p1, l1, dl, dr, p2, l2, band) */
    uint32_t h3 = 0x811C9DC5u;
    h3 = hash_step(h3, (p1 << 24) | (l1 << 20) | (dl << 16) | (dr << 12) | (p2 << 8) | (l2 << 4) | band);
    out_ctxs[3] = &ms->t3[hash_finalize(h3) & T3_MASK];

    /* T4: hashed temporal full cross transition + causal spatial diagonals */
    uint32_t h4 = 0x9E3779B9u;
    h4 = hash_step(h4, (tp << 24) | (tp_p1 << 20) | (tp_l1 << 16) | (tp_dn << 12) | (tp_rt << 8) | (p1 << 4) | l1);
    h4 = hash_step(h4, (dl << 16) | (dr << 12) | (band << 8) | (tp_far_eq << 2) | (tpp_eq_tp << 1) | pure);
    out_ctxs[4] = &ms->t4[hash_finalize(h4) & T4_MASK];

    /* T5: hashed fine boundary / static t-2 context */
    uint32_t h5 = 0x85EBCA6Bu;
    if (bnd) {
        h5 = hash_step(h5, (p1 << 24) | (l1 << 20) | (dl << 16) | (dr << 12) | (p2 << 8) | (l2 << 4) | tp);
        h5 = hash_step(h5, (tp_p1 << 28) | (tp_l1 << 24) | (tp_dl << 20) | (tp_dr << 16) | (tp_dn << 12) | (tp_rt << 8) | (p1_chg << 4) | l1_chg);
        h5 = hash_step(h5, (tp_p2 << 16) | (tp_dn2 << 12) | (band << 8) | (tpp_eq_tp << 4) | 1u);
    } else {
        h5 = hash_step(h5, (tp << 24) | (tpp << 20) | (tp_p1 << 16) | (tp_l1 << 12) | (tp_dn << 8) | (tp_rt << 4) | p1);
        h5 = hash_step(h5, (l1 << 16) | (band << 8) | (tp_far_eq << 2) | (tp_diag_eq << 1) | 0u);
    }
    out_ctxs[5] = &ms->t5[hash_finalize(h5) & T5_MASK];

    /* T6: dedicated high-precision pure-static table (160 entries) OR fast local ST+band (864 entries) */
    if (pure) {
        uint32_t idx6 = 864u + ((((tp * 4u + band) * 2u + tp_far_eq) * 2u + tp_diag_eq) * 2u + tpp_eq_tp);
        out_ctxs[6] = &ms->t6[idx6];
        *out_regime = 16u | (band << 2) | (tp_far_eq << 1) | tpp_eq_tp;
    } else {
        uint32_t idx6 = (((tp * 6u + p1) * 6u + l1) * 4u) + band;
        out_ctxs[6] = &ms->t6[idx6];
        *out_regime = (has_t1 << 3) | (bnd << 2) | (tp_agree << 1) | (p1_chg | l1_chg);
    }
    *out_is_pure = pure;
}

/* ---------- Public C API ---------- */

void mc_free(void *ptr) {
    free(ptr);
}

int mc_decode_header(
    const uint8_t *blob,
    size_t blob_len,
    int *out_n,
    int *out_h,
    int *out_w,
    int *out_bottom_up
) {
    if (!blob || blob_len < MC_HEADER_SIZE) {
        return MC_ERR_HEADER;
    }
    if (memcmp(blob, MC_MAGIC, 4) != 0) {
        return MC_ERR_HEADER;
    }
    uint16_t version = read_u16_le(blob + 4);
    uint16_t flags = read_u16_le(blob + 6);
    if (version != MC_VERSION || (flags & ~1u) != 0u) {
        return MC_ERR_HEADER;
    }
    uint32_t n = read_u32_le(blob + 8);
    uint32_t h = read_u32_le(blob + 12);
    uint32_t w = read_u32_le(blob + 16);
    if (n == 0u || h == 0u || w == 0u) {
        return MC_ERR_HEADER;
    }
    if (n > (uint32_t)INT32_MAX || h > (uint32_t)INT32_MAX || w > (uint32_t)INT32_MAX) {
        return MC_ERR_HEADER;
    }
    size_t total = 0u;
    if (check_dims_overflow((int)n, (int)h, (int)w, &total) != MC_ERR_OK) {
        return MC_ERR_HEADER;
    }
    if (out_n) *out_n = (int)n;
    if (out_h) *out_h = (int)h;
    if (out_w) *out_w = (int)w;
    if (out_bottom_up) *out_bottom_up = (int)(flags & 1u);
    return MC_ERR_OK;
}

static int run_codec(
    const uint8_t *in_maps,
    uint8_t *out_maps,
    uint32_t *out_freq_hit,
    int n,
    int h,
    int w,
    int bottom_up,
    int mode, /* 0 = encode, 1 = decode, 2 = bit_cost */
    RangeEnc *enc,
    RangeDec *dec
) {
    ModelState ms;
    int rc = model_init(&ms);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    size_t hw = (size_t)h * (size_t)w;
    int dy = bottom_up ? -1 : 1;
    int y_start = bottom_up ? (h - 1) : 0;

    uint32_t p_tab[MC_NUM_MODELS][MC_NUM_CLASSES];
    uint32_t mix_score[MC_NUM_CLASSES];
    uint32_t freq[MC_NUM_CLASSES];
    uint32_t cum[MC_NUM_CLASSES + 1];
    CtxEntry *ctxs[MC_NUM_MODELS];

    const uint8_t *ref_base = (mode == 1) ? out_maps : in_maps;

    for (int t = 0; t < n; t++) {
        uint32_t has_t1 = (t >= 1) ? 1u : 0u;
        uint32_t has_t2 = (t >= 2) ? 1u : 0u;
        size_t t_off = (size_t)t * hw;
        const uint8_t *prev1_frame = has_t1 ? (ref_base + (size_t)(t - 1) * hw) : NULL;
        const uint8_t *prev2_frame = has_t2 ? (ref_base + (size_t)(t - 2) * hw) : NULL;

        for (int yi = 0; yi < h; yi++) {
            int y = y_start + yi * dy;
            int y_p1 = y - dy;
            int y_p2 = y - 2 * dy;
            int y_dn = y + dy;
            int y_dn2 = y + 2 * dy;
            uint32_t band = (uint32_t)((y * 4) / h);

            int has_p1 = (y_p1 >= 0 && y_p1 < h);
            int has_p2 = (y_p2 >= 0 && y_p2 < h);
            int has_dn = (y_dn >= 0 && y_dn < h);
            int has_dn2 = (y_dn2 >= 0 && y_dn2 < h);

            size_t row_off = (size_t)y * (size_t)w;
            const uint8_t *cur_row_in = (mode == 1) ? NULL : (in_maps + t_off + row_off);
            uint8_t *cur_row_out = (mode == 1) ? (out_maps + t_off + row_off) : NULL;
            const uint8_t *p1_row = has_p1 ? (ref_base + t_off + (size_t)y_p1 * (size_t)w) : NULL;
            const uint8_t *p2_row = has_p2 ? (ref_base + t_off + (size_t)y_p2 * (size_t)w) : NULL;

            const uint8_t *t1_row = has_t1 ? (prev1_frame + row_off) : NULL;
            const uint8_t *t1_p1_row = (has_t1 && has_p1) ? (prev1_frame + (size_t)y_p1 * (size_t)w) : NULL;
            const uint8_t *t1_p2_row = (has_t1 && has_p2) ? (prev1_frame + (size_t)y_p2 * (size_t)w) : NULL;
            const uint8_t *t1_dn_row = (has_t1 && has_dn) ? (prev1_frame + (size_t)y_dn * (size_t)w) : NULL;
            const uint8_t *t1_dn2_row = (has_t1 && has_dn2) ? (prev1_frame + (size_t)y_dn2 * (size_t)w) : NULL;
            const uint8_t *t2_row = has_t2 ? (prev2_frame + row_off) : NULL;

            uint32_t l1 = MC_OOB;
            uint32_t l2 = MC_OOB;
            uint32_t dl = MC_OOB;
            uint32_t tp_l1 = MC_OOB;
            uint32_t tp_l2 = MC_OOB;
            uint32_t tp_dl = MC_OOB;

            for (int x = 0; x < w; x++) {
                uint32_t p1 = p1_row ? (uint32_t)p1_row[x] : MC_OOB;
                uint32_t dr = (p1_row && (x + 1 < w)) ? (uint32_t)p1_row[x + 1] : MC_OOB;
                uint32_t p2 = p2_row ? (uint32_t)p2_row[x] : MC_OOB;

                uint32_t tp = t1_row ? (uint32_t)t1_row[x] : MC_OOB;
                uint32_t tp_p1 = t1_p1_row ? (uint32_t)t1_p1_row[x] : MC_OOB;
                uint32_t tp_p2 = t1_p2_row ? (uint32_t)t1_p2_row[x] : MC_OOB;
                uint32_t tp_dn = t1_dn_row ? (uint32_t)t1_dn_row[x] : MC_OOB;
                uint32_t tp_dn2 = t1_dn2_row ? (uint32_t)t1_dn2_row[x] : MC_OOB;
                uint32_t tp_rt = (t1_row && (x + 1 < w)) ? (uint32_t)t1_row[x + 1] : MC_OOB;
                uint32_t tp_rt2 = (t1_row && (x + 2 < w)) ? (uint32_t)t1_row[x + 2] : MC_OOB;
                uint32_t tp_dr = (t1_p1_row && (x + 1 < w)) ? (uint32_t)t1_p1_row[x + 1] : MC_OOB;
                uint32_t tpp = t2_row ? (uint32_t)t2_row[x] : MC_OOB;

                uint32_t regime = 0u;
                uint32_t is_pure = 0u;
                lookup_contexts(
                    &ms,
                    p1, l1, dl, dr, p2, l2,
                    has_t1, tp, tp_p1, tp_l1, tp_dn, tp_rt, tp_dl, tp_dr,
                    tp_p2, tp_dn2, tp_l2, tp_rt2,
                    tpp, band,
                    ctxs, &regime, &is_pure
                );

                predict_and_mix(&ms, ctxs, regime, p_tab, mix_score, freq, cum);

                uint32_t s = 0u;
                if (mode == 0) {
                    s = (uint32_t)cur_row_in[x];
                    if (s >= MC_NUM_CLASSES) {
                        model_free(&ms);
                        return MC_ERR_VAL;
                    }
                    rc_encode_sym(enc, cum[s], freq[s]);
                    if (enc->error) {
                        model_free(&ms);
                        return MC_ERR_OOM;
                    }
                } else if (mode == 1) {
                    rc = rc_decode_sym(dec, freq, cum, &s);
                    if (rc != MC_ERR_OK) {
                        model_free(&ms);
                        return rc;
                    }
                    cur_row_out[x] = (uint8_t)s;
                } else {
                    s = (uint32_t)cur_row_in[x];
                    if (s >= MC_NUM_CLASSES) {
                        model_free(&ms);
                        return MC_ERR_VAL;
                    }
                    out_freq_hit[t_off + row_off + (size_t)x] = freq[s];
                }

                update_models_and_weights(&ms, ctxs, regime, p_tab, mix_score, s, is_pure);

                /* Advance causal horizontal window */
                l2 = l1;
                l1 = s;
                dl = p1;
                tp_l2 = tp_l1;
                tp_l1 = tp;
                tp_dl = tp_p1;
            }
        }
    }

    model_free(&ms);
    return MC_ERR_OK;
}

int mc_encode(
    const uint8_t *maps,
    int n,
    int h,
    int w,
    int bottom_up,
    uint8_t **out_buf,
    size_t *out_len
) {
    if (!maps || !out_buf || !out_len) {
        return MC_ERR_ARG;
    }
    size_t total = 0u;
    int rc = check_dims_overflow(n, h, w, &total);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    RangeEnc enc;
    rc = rc_enc_init(&enc, 4096u);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    for (size_t i = 0; i < MC_HEADER_SIZE; i++) {
        rc_put_byte(&enc, 0u);
    }
    if (enc.error) {
        free(enc.buf);
        return MC_ERR_OOM;
    }

    uint16_t flags = bottom_up ? 1u : 0u;
    memcpy(enc.buf, MC_MAGIC, 4);
    write_u16_le(enc.buf + 4, (uint16_t)MC_VERSION);
    write_u16_le(enc.buf + 6, flags);
    write_u32_le(enc.buf + 8, (uint32_t)n);
    write_u32_le(enc.buf + 12, (uint32_t)h);
    write_u32_le(enc.buf + 16, (uint32_t)w);

    rc = run_codec(maps, NULL, NULL, n, h, w, bottom_up ? 1 : 0, 0, &enc, NULL);
    if (rc != MC_ERR_OK) {
        free(enc.buf);
        return rc;
    }

    rc_enc_finish(&enc);
    if (enc.error) {
        free(enc.buf);
        return MC_ERR_OOM;
    }

    *out_buf = enc.buf;
    *out_len = enc.len;
    return MC_ERR_OK;
}

int mc_decode(
    const uint8_t *blob,
    size_t blob_len,
    uint8_t *out_maps,
    int *out_n,
    int *out_h,
    int *out_w,
    int *out_bottom_up
) {
    if (!out_maps) {
        return MC_ERR_ARG;
    }
    int n = 0, h = 0, w = 0, bottom_up = 0;
    int rc = mc_decode_header(blob, blob_len, &n, &h, &w, &bottom_up);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    RangeDec dec;
    rc = rc_dec_init(&dec, blob + MC_HEADER_SIZE, blob_len - MC_HEADER_SIZE);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    rc = run_codec(NULL, out_maps, NULL, n, h, w, bottom_up, 1, NULL, &dec);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    if (out_n) *out_n = n;
    if (out_h) *out_h = h;
    if (out_w) *out_w = w;
    if (out_bottom_up) *out_bottom_up = bottom_up;
    return MC_ERR_OK;
}

int mc_bit_cost(
    const uint8_t *maps,
    int n,
    int h,
    int w,
    int bottom_up,
    uint32_t *out_freq_hit
) {
    if (!maps || !out_freq_hit) {
        return MC_ERR_ARG;
    }
    size_t total = 0u;
    int rc = check_dims_overflow(n, h, w, &total);
    if (rc != MC_ERR_OK) {
        return rc;
    }

    return run_codec(maps, NULL, out_freq_hit, n, h, w, bottom_up ? 1 : 0, 2, NULL, NULL);
}
