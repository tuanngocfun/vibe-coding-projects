# Bug Fix: 3D Canvas Not Filling Container

**Issue:** 3D canvas floats in top portion of card instead of filling entire area

**Screenshot:** User's red marker shows canvas should fill entire gray box

**Root Cause:** 
`.scene-canvas` was using `width: 100%; height: 100%` but without absolute positioning, it doesn't properly fill the parent `.scene-card` container.

**Fix Applied:**
```css
/* Before */
.scene-canvas,
.scene-canvas > div {
  width: 100%;
  height: 100%;
}

/* After */
.scene-canvas,
.scene-canvas > div {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
```

**Why This Works:**
- `position: absolute` takes canvas out of normal flow
- `inset: 0` stretches it to all edges (top, right, bottom, left = 0)
- Parent `.scene-card` already has `position: relative` 
- This makes canvas fill entire 38rem height of card

**File Changed:** `app/globals.css` (line 350-354)

**Status:** ✅ Fixed

**User Action:** Refresh browser page to see fix
