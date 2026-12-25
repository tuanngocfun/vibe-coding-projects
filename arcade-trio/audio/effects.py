#!/usr/bin/env python3
"""Every effect in the arcade, written as synthesis layers (no recordings).

Ids are <bank>_<sound>; sound.js looks in the current game's bank first and then
in `ui`. Pitched cues are tuned to the key of that game's song (see songs/).
Usage: effects.py PATH_TO_SOUND_EFFECTS_SKILL OUTPUT.json
"""
import sys

sys.path.insert(0, sys.argv[1] + "/scripts")
from sfxkit import *  # noqa: E402,F403


def hz(note):
    names = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}
    semitone = names[note[0]] + note.count("#") - note[1:].count("b")
    return 440 * 2 ** ((semitone + 12 * (int(note[-1]) + 1) - 69) / 12)


def run(notes, step, make, start=0.0):
    """A figure: one voice per note, evenly spaced."""
    out = []
    for i, n in enumerate(notes):
        made = make(start + i * step, hz(n), i == len(notes) - 1)
        out += made if isinstance(made, list) else [made]
    return out


def mallet(t, f, last, gain=0):  # wooden bar with a soft sine under it
    n = 0.55 if last else 0.26
    return [modal(t, n, f, 26, modes=4, hardness=0.45, gain=gain, detune=4), tone(t, n, f, gain=gain - 9)]


def glassy(t, f, last, gain=0):  # struck glass
    n = 1.1 if last else 0.5
    return [modal(t, n, f, 170, modes=4, hardness=0.5, gain=gain, detune=3, ratios=[1, 2.76, 5.4, 8.9]), tone(t, n, f, gain=gain - 8)]


def brass(t, f, last, gain=0):  # filtered saw pair, a small horn section
    n = 0.62 if last else 0.15
    env = {"attack": 0.012, "hold": n * 0.45, "decay": n * 0.5}
    return [tone(t, n, f * d, wave="saw", env=env, gain=gain - 6, filt=lp(3400)) for d in (0.997, 1.004)] + [
        tone(t, n, f / 2, wave="triangle", env=env, gain=gain - 8)]


def neon(t, f, last, gain=0):  # a lit tube: buzzing tone with its hum
    n = 0.7 if last else 0.2
    return [fm(t, n, f, ratio=2, index=[[0, 1.6], [n, 0.2]], gain=gain - 3), tone(t, n, f, wave="triangle", gain=gain - 7)]


FEW = {"variants": 1}
OFTEN = {"variants": 3, "vary": {"pitch_cents": 45, "gain_db": 1.0}}
dry = {"style": False}
ROOM = {"room": {"size": 1.1, "decay": 0.7, "mix": 0.16}}
HALL = {"room": {"size": 2.0, "decay": 1.6, "mix": 0.24}}

sounds = [
    # ---------------------------------------------------------------- shared UI: cabinet buttons and coins
    sound("ui_click", "ui", "A cabinet button: plastic cap on a microswitch.", [
        crack(0, gain=-10, cutoff=3200, length=0.004), modal(0, 0.07, 620, 5, hardness=0.75), thump(0, 210, 120, 0.05, gain=-10)],
        trim_db=-5, **OFTEN, **dry),
    sound("ui_hover", "ui", "Passing over a cabinet: a small wooden tick.", [modal(0, 0.045, 1240, 4, modes=3, hardness=0.6)],
        trim_db=-13, **OFTEN, **dry),
    sound("ui_open", "ui", "A panel slides up.", [crack(0, gain=-9, cutoff=2600, length=0.005), whoosh(0, 0.16, 500, 2600, gain=2, peak=0.7),
        tone(0.02, 0.09, hz("g4"), wave="triangle", gain=-6), tone(0.08, 0.14, hz("c5"), wave="triangle", gain=-5)], trim_db=-7, **FEW, **dry),
    sound("ui_close", "ui", "The panel slides away: the opening, mirrored.", [crack(0, gain=-9, cutoff=2000, length=0.005), whoosh(0, 0.15, 400, 1900, gain=1, peak=0.3),
        tone(0.02, 0.09, hz("c5"), wave="triangle", gain=-6), tone(0.08, 0.13, hz("g4"), wave="triangle", gain=-5)], trim_db=-8, **FEW, **dry),
    sound("ui_launch", "ui", "A cabinet wakes: relay clunk, tube flyback, rising chord.", [
        crack(0, gain=-4, cutoff=2200), thump(0, 170, 60, 0.18), tone(0.03, 0.5, [[0, 900], [0.5, 5200]], gain=-24)]
        + run(["c4", "g4", "c5", "eb5"], 0.06, lambda t, f, l: neon(t, f, l, -3), 0.05), chain=ROOM, trim_db=-2, **FEW),
    sound("ui_token", "ui", "A coin drops in and rings.", [
        modal(0, 0.5, 2093, 300, modes=5, hardness=0.8, gain=-3, ratios=[1, 1.52, 2.41, 3.3, 4.7]), crack(0, gain=-12, cutoff=5000, length=0.004),
        modal(0.09, 0.9, 2794, 340, modes=5, hardness=0.8, gain=-1, ratios=[1, 1.5, 2.37, 3.36, 4.6]),
        tone(0.09, 0.7, hz("f5"), gain=-10)], chain=ROOM, trim_db=-3, **FEW),
    sound("ui_powerup", "ui", "Something good: three rising mallets.", run(["c5", "eb5", "g5"], 0.065, mallet), trim_db=-3, **FEW),
    sound("ui_win", "ui", "A plain fanfare.", run(["c5", "eb5", "g5", "c6"], 0.1, mallet), chain=ROOM, **FEW),
    sound("ui_gameover", "ui", "The lights go down.", run(["g4", "eb4", "d4", "c4"], 0.15, mallet), chain=ROOM, trim_db=-1, **FEW),

    # ---------------------------------------------------------------- Tetris (A minor): hard candy blocks on wood
    sound("tetris_move", "retro", "A block slides one cell.", [modal(0, 0.05, 520, 4, modes=3, hardness=0.6), noise(0, 0.02, filt=bp(2400), gain=-8)],
        trim_db=-11, **OFTEN),
    sound("tetris_rotate", "retro", "A block flips over.", [modal(0, 0.06, 660, 5, modes=3, hardness=0.6),
        tone(0.01, 0.07, [[0, 520], [0.07, 880]], wave="triangle", gain=-7)], trim_db=-9, **OFTEN),
    sound("tetris_lock", "retro", "A block settles into place.", [modal(0, 0.1, 300, 5, hardness=0.7), thump(0, 150, 82, 0.09, gain=-3)],
        trim_db=-7, **OFTEN),
    sound("tetris_drop", "impact", "A block slams home.", [crack(0, gain=-5, cutoff=2600), thump(0, 190, 58, 0.2), modal(0, 0.14, 240, 6, hardness=0.85, gain=-2)],
        trim_db=-3, **OFTEN),
    sound("tetris_hold", "retro", "Into the pocket: two soft notes.", run(["a4", "e5"], 0.06, lambda t, f, l: tone(t, 0.12, f, wave="triangle")), trim_db=-7, **FEW),
    sound("tetris_clear", "retro", "A row snaps away: marimba run with a sweep.", run(["a4", "c5", "e5", "a5"], 0.05, mallet)
        + [whoosh(0, 0.32, 700, 5200, gain=4, peak=0.55)], chain=ROOM, trim_db=-2, **FEW),
    sound("tetris_tetris", "retro", "Four rows at once: a full chord over a boom.", run(["a4", "c5", "e5", "a5", "c6", "e6"], 0.055, mallet)
        + run(["a3", "a4"], 0.3, lambda t, f, l: brass(t, f, l, -4)) + [thump(0, 120, 42, 0.5), whoosh(0, 0.7, 500, 7000, gain=5, peak=0.5)], chain=HALL, **FEW),
    sound("tetris_win", "retro", "Goal reached.", run(["a4", "e5", "a5", "c#6", "e6"], 0.1, mallet)
        + run(["a3", "e4", "a4", "c#5"], 0.1, lambda t, f, l: brass(t, f, l, -8), 0.05), chain=HALL, **FEW),
    sound("tetris_gameover", "retro", "The stack topples.", run(["e5", "c5", "a4", "f4", "e4", "a3"], 0.13, mallet)
        + [thump(0.65, 110, 38, 0.6, gain=2), rumble(0.65, 160, 0.8, gain=2)], chain=ROOM, trim_db=-1, **FEW),

    # ---------------------------------------------------------------- Alien Shooter (E Phrygian): electricity and debris
    sound("alien_shoot", "scifi", "Our gun, heard several times a second: short and light.", [
        tone(0, 0.085, [[0, 1500], [0.085, 320]], wave="triangle"), fm(0, 0.05, [[0, 2300], [0.05, 700]], ratio=1.5, index=1.2, gain=-9),
        noise(0, 0.012, color="white", filt=hp(4000), gain=-8)], trim_db=-12, **OFTEN),
    sound("alien_hit", "scifi", "A shot lands on shell.", [crack(0, gain=-3, cutoff=3600), modal(0, 0.1, 410, 12, hardness=0.9, gain=-3),
        thump(0, 260, 110, 0.07, gain=-4)], trim_db=-8, **OFTEN),
    sound("alien_explosion", "impact", "One of them bursts.", [crack(0, gain=0), noise(0, 0.42, filt={"type": "lowpass", "cutoff": [[0, 5200], [0.42, 240]], "q": 0.7}, gain=5),
        thump(0, 170, 40, 0.34, gain=2), rumble(0, 190, 0.5, gain=0)], chain={"saturation": {"drive": 0.35, "mix": 0.6}}, trim_db=-3, **OFTEN),
    sound("alien_powerup", "scifi", "A pickup charges the ship.", run(["e5", "b5", "e6"], 0.055, neon) + [tone(0, 0.4, [[0, 330], [0.4, 1320]], wave="triangle", gain=-12)],
        chain=ROOM, trim_db=-3, **FEW),
    sound("alien_nova", "scifi", "The nova: a breath in, then everything goes white.", [
        whoosh(0, 0.16, 300, 4200, gain=6, peak=0.9), crack(0.13, gain=2), noise(0.13, 1.3, filt={"type": "lowpass", "cutoff": [[0, 9000], [1.3, 180]], "q": 0.7}, gain=7),
        thump(0.13, 130, 28, 1.1, gain=5), rumble(0.13, 130, 1.5, gain=5), fm(0.13, 0.9, [[0, 1900], [0.9, 160]], ratio=1.41, index=[[0, 5], [0.9, 0.5]], gain=-9)],
        chain=HALL, trim_db=2, **FEW),
    sound("alien_warn", "scifi", "Something big: a rough two-note alarm.", [
        tone(t, 0.17, hz(n), wave="saw", env={"attack": 0.006, "hold": 0.11, "decay": 0.05}, filt=lp(2600), tremolo={"rate_hz": 60, "depth": 0.6}, gain=-2)
        for t, n in ((0, "e5"), (0.2, "f5"), (0.4, "e5"), (0.6, "f5"))], trim_db=-3, **FEW),
    sound("alien_win", "scifi", "The boss is down.", run(["e4", "g4", "b4", "e5", "g#5", "b5"], 0.09, lambda t, f, l: brass(t, f, l)), chain=HALL, **FEW),
    sound("alien_gameover", "scifi", "The ship loses power.", [tone(0, 1.3, [[0, 520], [1.3, 48]], wave="saw", filt=lp(1700), gain=-3),
        tone(0, 1.3, [[0, 392], [1.3, 41]], wave="square", filt=lp(900), gain=-8), rumble(0.1, 170, 1.3, gain=2)], chain=HALL, trim_db=-1, **FEW),

    # ---------------------------------------------------------------- Chess (D): boxwood on a real board
    sound("chess_move", "foley", "A felted piece set down on wood.", [modal(0, 0.14, 360, 6, hardness=0.6), thump(0, 170, 95, 0.08, gain=-4), noise(0, 0.02, filt=lp(1800), gain=-6)],
        trim_db=-5, **OFTEN),
    sound("chess_capture", "foley", "Piece knocks piece, then takes its square.", [modal(0, 0.09, 720, 7, hardness=0.9, gain=-1), crack(0, gain=-8, cutoff=3400),
        modal(0.075, 0.16, 330, 6, hardness=0.75), thump(0.075, 180, 80, 0.11, gain=-1)], trim_db=-3, **OFTEN),
    sound("chess_check", "foley", "A quiet bell of warning.", [*glassy(0, hz("a5"), False, -2), *glassy(0.11, hz("d6"), True, -2), modal(0, 0.12, 360, 6, gain=-5)],
        chain=HALL, trim_db=-3, **FEW),
    sound("chess_win", "foley", "Mate: a warm resolved chord.", run(["d4", "a4", "d5", "f#5", "a5"], 0.09, mallet) + run(["d3", "a3"], 0.18, lambda t, f, l: tone(t, 1.0, f, wave="triangle", gain=-4)),
        chain=HALL, **FEW),
    sound("chess_gameover", "foley", "The king is laid on its side.", run(["a4", "f4", "d4"], 0.2, mallet) + [
        modal(0.62, 0.12, 300, 6, gain=2), modal(0.80, 0.1, 340, 6, gain=-3), modal(0.91, 0.08, 370, 6, gain=-8)], chain=HALL, trim_db=-2, **FEW),

    # ---------------------------------------------------------------- Tidewall (D minor): clay, water, brass
    sound("tidewall_move", "foley", "A clay block shifts.", [noise(0, 0.05, filt=bp(900), gain=4), modal(0, 0.05, 330, 3, modes=3, hardness=0.45)], trim_db=-11, **OFTEN),
    sound("tidewall_rotate", "foley", "A clay block turns.", [noise(0, 0.08, filt=bp(1300), gain=2), modal(0, 0.06, 430, 4, modes=3, hardness=0.5)], trim_db=-9, **OFTEN),
    sound("tidewall_drop", "impact", "Clay meets wall.", [crack(0, gain=-6, cutoff=1800), thump(0, 150, 52, 0.22), modal(0, 0.13, 190, 4, hardness=0.7), noise(0, 0.09, filt=lp(900), gain=2)],
        trim_db=-3, **OFTEN),
    sound("tidewall_clear", "magic", "A course is sealed: harp-like run and a lap of water.", run(["d5", "f5", "a5", "d6"], 0.055, mallet)
        + [noise(0.05, 0.5, filt=bp(1500, 0.8), env=[[0, 0], [0.15, 1], [0.5, 0]], gain=4)], chain=ROOM, trim_db=-2, **FEW),
    sound("tidewall_glass", "magic", "A glass brick sings.", glassy(0, hz("a5"), True), chain=ROOM, trim_db=-5, variants=3, vary={"pitch_cents": 25}),
    sound("tidewall_powerup", "magic", "A flare goes up.", run(["d5", "a5", "f6"], 0.06, glassy) + [whoosh(0, 0.35, 600, 4200, gain=3)], chain=ROOM, trim_db=-3, **FEW),
    sound("tidewall_explosion", "impact", "Blocks burst out of the wall.", [crack(0, gain=0), thump(0, 150, 38, 0.4, gain=3), noise(0, 0.5, filt={"type": "lowpass", "cutoff": [[0, 3800], [0.5, 200]], "q": 0.7}, gain=5),
        modal(0.09, 0.09, 420, 4, gain=-8), modal(0.17, 0.09, 350, 4, gain=-10), modal(0.27, 0.08, 480, 4, gain=-13)], trim_db=-1, variants=2, vary={"pitch_cents": 60}),
    sound("tidewall_splash", "impact", "The wave breaks over the top.", [noise(0, 1.8, filt={"type": "lowpass", "cutoff": [[0, 900], [0.3, 6500], [1.8, 500]], "q": 0.7},
        env=[[0, 0], [0.3, 1], [0.7, 0.55], [1.8, 0]], gain=5), rumble(0.05, 170, 1.4, gain=5, attack=0.2), thump(0.25, 100, 34, 0.6, gain=2)], chain=HALL, trim_db=1, **FEW),
    sound("tidewall_gameover", "magic", "A horn from the far shore, going under.", run(["a4", "f4", "d4"], 0.26, lambda t, f, l: brass(t, f, True)), chain=HALL, trim_db=-2, **FEW),

    # ---------------------------------------------------------------- Glide Hockey (F minor): plastic, air and a crowd of lights
    sound("hockey_puck", "impact", "Mallet, puck, rail: hard plastic.", [crack(0, gain=-2, cutoff=4200, length=0.005), modal(0, 0.08, 980, 7, hardness=0.95), thump(0, 260, 130, 0.05, gain=-5)],
        trim_db=-4, variants=4, vary={"pitch_cents": 90, "gain_db": 1.5}),
    sound("hockey_powerup", "retro", "The table lights up.", run(["f5", "ab5", "c6"], 0.055, neon), trim_db=-3, **FEW),
    sound("hockey_tetris", "retro", "Goal: slot rattle, siren, brass.", [modal(0, 0.1, 520, 6, gain=2), modal(0.07, 0.09, 430, 6, gain=0), thump(0, 170, 60, 0.2),
        tone(0.1, 0.55, [[0, 520], [0.18, 1040], [0.36, 620], [0.55, 1100]], wave="square", filt=lp(2600), gain=-12)]
        + run(["f4", "ab4", "c5", "f5"], 0.085, lambda t, f, l: brass(t, f, l), 0.12), chain=ROOM, **FEW),
    sound("hockey_hit", "retro", "Their goal: the slot rattles and the lights sag.", [modal(0, 0.1, 500, 6, gain=2), modal(0.07, 0.09, 410, 6), thump(0, 160, 52, 0.25, gain=1),
        tone(0.1, 0.4, [[0, 349], [0.4, 175]], wave="saw", filt=lp(1200), gain=-5)], trim_db=-3, **FEW),
    sound("hockey_win", "retro", "Match won.", run(["f4", "c5", "f5", "ab5", "c6", "f6"], 0.095, lambda t, f, l: brass(t, f, l)) + run(["f5", "c6", "f6"], 0.19, lambda t, f, l: neon(t, f, l, -6)), chain=HALL, **FEW),
    sound("hockey_gameover", "retro", "The table powers down.", run(["c5", "ab4", "f4", "c4"], 0.15, lambda t, f, l: brass(t, f, l)) + [tone(0.55, 0.8, [[0, 220], [0.8, 50]], wave="saw", filt=lp(700), gain=-5)],
        chain=ROOM, trim_db=-2, **FEW),

    # ---------------------------------------------------------------- Signwright (G): glass tube, bench, transformer
    sound("signwright_move", "foley", "A step across the bench.", [modal(0, 0.05, 460, 4, modes=3, hardness=0.5), thump(0, 180, 110, 0.05, gain=-6)], trim_db=-10, **OFTEN),
    sound("signwright_drop", "foley", "A sign letter slides along the bench.", [noise(0, 0.11, filt=bp(1100), gain=5), modal(0.07, 0.1, 280, 6, hardness=0.7), thump(0.07, 150, 80, 0.08, gain=-4)],
        trim_db=-6, **OFTEN),
    sound("signwright_lock", "foley", "That way is blocked: a dull knock.", [modal(0, 0.09, 210, 4, hardness=0.4), thump(0, 130, 75, 0.09, gain=-2)], trim_db=-7, **OFTEN),
    sound("signwright_buzz", "scifi", "A rule catches: the tube strikes and hums.", [
        noise(0, 0.03, color="white", filt=hp(3000), gain=-6), noise(0.05, 0.02, color="white", filt=hp(3000), gain=-9),
        tone(0.06, 0.45, hz("g3"), wave="saw", filt=bp(1100, 0.8), tremolo={"rate_hz": 100, "depth": 0.5}, gain=5)] + neon(0.06, hz("d5"), True, -5), trim_db=-4, crackle=True, **FEW),
    sound("signwright_powerup", "magic", "A rule changes the world.", run(["g4", "b4", "d5", "f#5"], 0.06, neon), chain=ROOM, trim_db=-3, **FEW),
    sound("signwright_explosion", "impact", "A tube breaks.", [crack(0, gain=0, cutoff=6000), thump(0, 180, 70, 0.14, gain=-3)] + [
        modal(t, 0.4, f, 120, modes=4, hardness=0.9, gain=g, ratios=[1, 2.32, 4.25, 6.6]) for t, f, g in ((0, 1900, -2), (0.03, 2600, -5), (0.08, 2250, -8), (0.14, 3100, -11), (0.22, 2750, -15))],
        chain=ROOM, trim_db=-3, variants=2, vary={"pitch_cents": 80}),
    sound("signwright_win", "magic", "The sign lights, letter by letter.", run(["g4", "b4", "d5", "f#5", "a5", "b5"], 0.1, neon) + run(["g4", "d5", "g5"], 0.2, mallet), chain=HALL, **FEW),

    # ---------------------------------------------------------------- Quarter Turn (E minor / G): stone, brass gears, lamps
    sound("quarter_move", "foley", "A soft step on stone.", [noise(0, 0.05, filt=lp(1500), gain=3), modal(0, 0.05, 540, 4, modes=3, hardness=0.4), thump(0, 150, 95, 0.05, gain=-6)], trim_db=-10, **OFTEN),
    sound("quarter_lock", "foley", "No path that way: a muted knock.", [modal(0, 0.09, 260, 4, hardness=0.4), thump(0, 130, 80, 0.08, gain=-4)], trim_db=-7, **OFTEN),
    sound("quarter_turn", "magic", "The building turns a quarter on its bearing.", [
        noise(0, 0.42, color="brown", filt=bp(260, 0.7), env=[[0, 0], [0.12, 1], [0.34, 0.8], [0.42, 0]], gain=8),
        *[modal(t, 0.06, 760, 9, modes=3, hardness=0.8, gain=-9) for t in (0.06, 0.13, 0.2, 0.27)], thump(0.36, 130, 55, 0.2, gain=1), modal(0.36, 0.2, 300, 14, gain=-3),
        *glassy(0.36, hz("b4"), False, -9)], chain=HALL, trim_db=-3, variants=2, vary={"pitch_cents": 40}),
    sound("quarter_hold", "magic", "The lift carries you.", [noise(0, 0.5, color="brown", filt=bp(320, 0.7), env=[[0, 0], [0.1, 1], [0.4, 0.8], [0.5, 0]], gain=6),
        tone(0, 0.5, [[0, hz("e4")], [0.5, hz("b4")]], wave="triangle", gain=-5), modal(0.46, 0.14, 420, 14, gain=-4)], chain=ROOM, trim_db=-5, **FEW),
    sound("quarter_powerup", "magic", "A lamp takes the flame.", [noise(0, 0.25, filt=bp(1800, 0.8), env=[[0, 0], [0.08, 1], [0.25, 0]], gain=2)] + run(["e5", "b5"], 0.08, glassy, 0.04), chain=HALL, trim_db=-3, **FEW),
    sound("quarter_levelup", "magic", "The last lamp: the way opens.", [noise(0, 0.3, filt=bp(1800, 0.8), env=[[0, 0], [0.08, 1], [0.3, 0]], gain=2)]
        + run(["e5", "g5", "b5", "e6"], 0.09, glassy, 0.04), chain=HALL, trim_db=-1, **FEW),
    sound("quarter_win", "magic", "Through the door.", run(["g4", "b4", "d5", "g5", "b5"], 0.13, glassy) + run(["g3", "d4", "g4"], 0.2, mallet), chain=HALL, **FEW),
]

save(sys.argv[2], "After Hours Arcade", sounds, variants=1, seed=1225,
     style={"space": {"size": 0.7, "decay": 0.25, "mix": 0.07}},
     flows=[{"name": "stack and clear", "sounds": ["tetris_move", "tetris_rotate", "tetris_drop", "tetris_clear"], "gap": 0.15},
            {"name": "swarm", "sounds": ["alien_shoot", "alien_shoot", "alien_hit", "alien_shoot", "alien_explosion"], "gap": 0.05},
            {"name": "choose a cabinet", "sounds": ["ui_hover", "ui_hover", "ui_click", "ui_launch"], "gap": 0.2}])
