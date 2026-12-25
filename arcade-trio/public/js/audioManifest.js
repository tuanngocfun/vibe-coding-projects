// Written by audio/build.py. Do not edit by hand.
export const SONGS = Object.freeze({
  "hub": {
    "title": "After Hours",
    "base": "/audio/music/hub-base.mp3?v=323df6ffd2",
    "loopStart": 0.2,
    "loopEnd": 45.914271
  },
  "tetris": {
    "title": "Stacking Up",
    "base": "/audio/music/tetris-base.mp3?v=a677a2a4f4",
    "high": "/audio/music/tetris-high.mp3?v=8b62d6c2d1",
    "loopStart": 0.2,
    "loopEnd": 31.167729
  },
  "alien": {
    "title": "Low Orbit",
    "base": "/audio/music/alien-base.mp3?v=7df438adeb",
    "high": "/audio/music/alien-high.mp3?v=148ce6d399",
    "loopStart": 0.2,
    "loopEnd": 28.026083
  },
  "chess": {
    "title": "Long Think",
    "base": "/audio/music/chess-base.mp3?v=3b828a9942",
    "high": "/audio/music/chess-high.mp3?v=f4efb5d31d",
    "loopStart": 0.2,
    "loopEnd": 29.290896
  },
  "tidewall": {
    "title": "Ahead of the Water",
    "base": "/audio/music/tidewall-base.mp3?v=2d6c245783",
    "high": "/audio/music/tidewall-high.mp3?v=a9bd69ea99",
    "loopStart": 0.2,
    "loopEnd": 34.485708
  },
  "hockey": {
    "title": "Hot Puck",
    "base": "/audio/music/hockey-base.mp3?v=d5b186ee54",
    "high": "/audio/music/hockey-high.mp3?v=f61ba20461",
    "loopStart": 0.2,
    "loopEnd": 34.485708
  },
  "signwright": {
    "title": "Tube Bender",
    "base": "/audio/music/signwright-base.mp3?v=428df45e48",
    "loopStart": 0.2,
    "loopEnd": 41.939125
  },
  "quarter": {
    "title": "Lamplight",
    "base": "/audio/music/quarter-base.mp3?v=54f3a1e3a6",
    "high": "/audio/music/quarter-high.mp3?v=d9bfc5035d",
    "loopStart": 0.2,
    "loopEnd": 26.866667
  }
});

export const EFFECTS = Object.freeze({
  "alien": {
    "explosion": [
      "/audio/sfx/alien_explosion_01.mp3?v=806a25fc04",
      "/audio/sfx/alien_explosion_02.mp3?v=815efc28dc",
      "/audio/sfx/alien_explosion_03.mp3?v=79408e1699"
    ],
    "gameover": [
      "/audio/sfx/alien_gameover_01.mp3?v=5326bbe633"
    ],
    "hit": [
      "/audio/sfx/alien_hit_01.wav?v=031fb8ad43",
      "/audio/sfx/alien_hit_02.wav?v=20c19f804c",
      "/audio/sfx/alien_hit_03.wav?v=41de5433c2"
    ],
    "nova": [
      "/audio/sfx/alien_nova_01.mp3?v=75c0d77cde"
    ],
    "powerup": [
      "/audio/sfx/alien_powerup_01.mp3?v=143a418cb6"
    ],
    "shoot": [
      "/audio/sfx/alien_shoot_01.wav?v=345c42ebb8",
      "/audio/sfx/alien_shoot_02.wav?v=27e07ca086",
      "/audio/sfx/alien_shoot_03.wav?v=7e57894cae"
    ],
    "warn": [
      "/audio/sfx/alien_warn_01.mp3?v=60126e8854"
    ],
    "win": [
      "/audio/sfx/alien_win_01.mp3?v=7a922795d3"
    ]
  },
  "chess": {
    "capture": [
      "/audio/sfx/chess_capture_01.wav?v=2ab61fc1c3",
      "/audio/sfx/chess_capture_02.wav?v=417a5af2ec",
      "/audio/sfx/chess_capture_03.wav?v=60a1ed9568"
    ],
    "check": [
      "/audio/sfx/chess_check_01.mp3?v=0756c21d78"
    ],
    "gameover": [
      "/audio/sfx/chess_gameover_01.mp3?v=5845f7f6b4"
    ],
    "move": [
      "/audio/sfx/chess_move_01.wav?v=a3e176ab82",
      "/audio/sfx/chess_move_02.wav?v=3849278da4",
      "/audio/sfx/chess_move_03.wav?v=5cc8a002b2"
    ],
    "win": [
      "/audio/sfx/chess_win_01.mp3?v=2d34090f45"
    ]
  },
  "hockey": {
    "gameover": [
      "/audio/sfx/hockey_gameover_01.mp3?v=e7bda66aee"
    ],
    "hit": [
      "/audio/sfx/hockey_hit_01.mp3?v=8859f2155a"
    ],
    "powerup": [
      "/audio/sfx/hockey_powerup_01.mp3?v=40d442c46c"
    ],
    "puck": [
      "/audio/sfx/hockey_puck_01.wav?v=e305f0fd84",
      "/audio/sfx/hockey_puck_02.wav?v=10d843bd14",
      "/audio/sfx/hockey_puck_03.wav?v=435a817821",
      "/audio/sfx/hockey_puck_04.wav?v=4c7102bc8d"
    ],
    "tetris": [
      "/audio/sfx/hockey_tetris_01.mp3?v=d7483315c0"
    ],
    "win": [
      "/audio/sfx/hockey_win_01.mp3?v=7630e9cc8a"
    ]
  },
  "quarter": {
    "hold": [
      "/audio/sfx/quarter_hold_01.mp3?v=ef61bcd75a"
    ],
    "levelup": [
      "/audio/sfx/quarter_levelup_01.mp3?v=9824723a8b"
    ],
    "lock": [
      "/audio/sfx/quarter_lock_01.wav?v=0da1dffd55",
      "/audio/sfx/quarter_lock_02.wav?v=ac0e1d7787",
      "/audio/sfx/quarter_lock_03.wav?v=bb7fc99e81"
    ],
    "move": [
      "/audio/sfx/quarter_move_01.wav?v=bf13553a2c",
      "/audio/sfx/quarter_move_02.wav?v=4dd99110f6",
      "/audio/sfx/quarter_move_03.wav?v=b52d5c4431"
    ],
    "powerup": [
      "/audio/sfx/quarter_powerup_01.mp3?v=8c42bf86fa"
    ],
    "turn": [
      "/audio/sfx/quarter_turn_01.mp3?v=530e89d034",
      "/audio/sfx/quarter_turn_02.mp3?v=846892eeb4"
    ],
    "win": [
      "/audio/sfx/quarter_win_01.mp3?v=d3e377d3e4"
    ]
  },
  "signwright": {
    "buzz": [
      "/audio/sfx/signwright_buzz_01.mp3?v=78e1742bb5"
    ],
    "drop": [
      "/audio/sfx/signwright_drop_01.wav?v=2e9e4476b5",
      "/audio/sfx/signwright_drop_02.wav?v=1f7a6c9e9c",
      "/audio/sfx/signwright_drop_03.wav?v=f6948c1ff9"
    ],
    "explosion": [
      "/audio/sfx/signwright_explosion_01.mp3?v=4e1209310f",
      "/audio/sfx/signwright_explosion_02.mp3?v=90fb6200ec"
    ],
    "lock": [
      "/audio/sfx/signwright_lock_01.wav?v=5c506d95b5",
      "/audio/sfx/signwright_lock_02.wav?v=6270051f22",
      "/audio/sfx/signwright_lock_03.wav?v=f54a90a9af"
    ],
    "move": [
      "/audio/sfx/signwright_move_01.wav?v=17e7ef43f9",
      "/audio/sfx/signwright_move_02.wav?v=0c88fc4f34",
      "/audio/sfx/signwright_move_03.wav?v=cc5455bf6b"
    ],
    "powerup": [
      "/audio/sfx/signwright_powerup_01.mp3?v=1766f4c3bf"
    ],
    "win": [
      "/audio/sfx/signwright_win_01.mp3?v=28f684bc86"
    ]
  },
  "tetris": {
    "clear": [
      "/audio/sfx/tetris_clear_01.mp3?v=8142d4399d"
    ],
    "drop": [
      "/audio/sfx/tetris_drop_01.wav?v=eb429b0330",
      "/audio/sfx/tetris_drop_02.wav?v=eb7bbdae24",
      "/audio/sfx/tetris_drop_03.wav?v=a792a47bf0"
    ],
    "gameover": [
      "/audio/sfx/tetris_gameover_01.mp3?v=d0b21fa28b"
    ],
    "hold": [
      "/audio/sfx/tetris_hold_01.wav?v=6c1bb276aa"
    ],
    "lock": [
      "/audio/sfx/tetris_lock_01.wav?v=5b9dbe856c",
      "/audio/sfx/tetris_lock_02.wav?v=4dd04c0424",
      "/audio/sfx/tetris_lock_03.wav?v=a11c075b60"
    ],
    "move": [
      "/audio/sfx/tetris_move_01.wav?v=aa47cb3626",
      "/audio/sfx/tetris_move_02.wav?v=7ffc04aa12",
      "/audio/sfx/tetris_move_03.wav?v=451fd3f068"
    ],
    "rotate": [
      "/audio/sfx/tetris_rotate_01.wav?v=838e9459a4",
      "/audio/sfx/tetris_rotate_02.wav?v=0392052a47",
      "/audio/sfx/tetris_rotate_03.wav?v=aad3253682"
    ],
    "tetris": [
      "/audio/sfx/tetris_tetris_01.mp3?v=1430c4b858"
    ],
    "win": [
      "/audio/sfx/tetris_win_01.mp3?v=4fae644fcc"
    ]
  },
  "tidewall": {
    "clear": [
      "/audio/sfx/tidewall_clear_01.mp3?v=e09730a42b"
    ],
    "drop": [
      "/audio/sfx/tidewall_drop_01.wav?v=3b569261a2",
      "/audio/sfx/tidewall_drop_02.wav?v=7c986b7738",
      "/audio/sfx/tidewall_drop_03.wav?v=6d98bb24ef"
    ],
    "explosion": [
      "/audio/sfx/tidewall_explosion_01.mp3?v=0306e3d526",
      "/audio/sfx/tidewall_explosion_02.mp3?v=a4a6599195"
    ],
    "gameover": [
      "/audio/sfx/tidewall_gameover_01.mp3?v=48696e3ef3"
    ],
    "glass": [
      "/audio/sfx/tidewall_glass_01.mp3?v=20ffc9a298",
      "/audio/sfx/tidewall_glass_02.mp3?v=d99bd5f068",
      "/audio/sfx/tidewall_glass_03.mp3?v=aa42a27e31"
    ],
    "move": [
      "/audio/sfx/tidewall_move_01.wav?v=7f4e3b4286",
      "/audio/sfx/tidewall_move_02.wav?v=0dadaae1a9",
      "/audio/sfx/tidewall_move_03.wav?v=64be384189"
    ],
    "powerup": [
      "/audio/sfx/tidewall_powerup_01.mp3?v=8f056f46c1"
    ],
    "rotate": [
      "/audio/sfx/tidewall_rotate_01.wav?v=1e789d7461",
      "/audio/sfx/tidewall_rotate_02.wav?v=9e74d34328",
      "/audio/sfx/tidewall_rotate_03.wav?v=4607ae8d04"
    ],
    "splash": [
      "/audio/sfx/tidewall_splash_01.mp3?v=d73123bbd4"
    ]
  },
  "ui": {
    "click": [
      "/audio/sfx/ui_click_01.wav?v=803863a664",
      "/audio/sfx/ui_click_02.wav?v=59c1205e2d",
      "/audio/sfx/ui_click_03.wav?v=06682e84fb"
    ],
    "close": [
      "/audio/sfx/ui_close_01.wav?v=f5d5346df6"
    ],
    "gameover": [
      "/audio/sfx/ui_gameover_01.mp3?v=4e31b5ec9a"
    ],
    "hover": [
      "/audio/sfx/ui_hover_01.wav?v=ed88a5eaf6",
      "/audio/sfx/ui_hover_02.wav?v=88ef19c9e6",
      "/audio/sfx/ui_hover_03.wav?v=3d106838d1"
    ],
    "launch": [
      "/audio/sfx/ui_launch_01.mp3?v=14c39a3064"
    ],
    "open": [
      "/audio/sfx/ui_open_01.wav?v=e4e92c2fb7"
    ],
    "powerup": [
      "/audio/sfx/ui_powerup_01.mp3?v=955b0f89a4"
    ],
    "token": [
      "/audio/sfx/ui_token_01.mp3?v=aa8dcdcf1c"
    ],
    "win": [
      "/audio/sfx/ui_win_01.mp3?v=5ba52d4fcd"
    ]
  }
});
