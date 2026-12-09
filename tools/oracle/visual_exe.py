# -*- coding: utf-8 -*-
# Phase 6 visual check, step 1: drive the real shipped exe under Wine.
#
# Usage: tools/oracle/visual_exe.sh OUT_DIR [tour|startup|cont]  (it runs this file through run.sh)
#
# Starts a COPY of dist/OctopusBoy.exe ($ORACLE_HOME/exe, made by
# setup_oracle.sh, without sav.sav: the exe writes content/sav.sav), finds its window, and posts key
# messages to that window only (wingdi.post_key; no host keyboard input). At
# each "snap" step it prints "SNAP <name>" and waits for OUT_DIR/<name>.ack. The
# host script then captures that one window. Times are real milliseconds after
# the window appears, so the exe frames do not line up exactly with a replay.
import os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wingdi

TITLE = u'OctopusBoy'

TOUR = [
    # The exe needs about 9-10 s under Wine before the title starts, and the menu
    # (keys) is enabled 260 title frames later (visual-startup run, 2026-12-02).
    ('wait', 18000), ('snap', 'title'),
    ('tap', 'down'), ('wait', 200), ('tap', 'down'), ('wait', 500), ('snap', 'menu-help'),
    ('tap', 'return'), ('wait', 1500), ('snap', 'help'),
    ('tap', 'return'), ('wait', 1500), ('tap', 'down'), ('wait', 400),
    ('tap', 'return'), ('wait', 1500), ('snap', 'credits'),
    ('tap', 'return'), ('wait', 1500),
    ('tap', 'up'), ('wait', 200), ('tap', 'up'), ('wait', 200), ('tap', 'up'), ('wait', 500),
    ('snap', 'menu-start'),
    ('tap', 'return'), ('wait', 2500), ('snap', 'cutscene1'),
] + [('tap', 'return'), ('wait', 1500)] * 7 + [
    ('wait', 3000), ('snap', 'level1'),
    ('tap', 'return'), ('wait', 800), ('snap', 'level1-pause'),
    ('tap', 'return'), ('wait', 300), ('down', 'right'), ('wait', 900), ('up', 'right'), ('wait', 600),
    ('snap', 'level1-moved'),
    ('tap', 'escape'), ('wait', 1000), ('snap', 'title-again'),
    ('tap', 'escape'), ('wait', 1500),
]

# Startup timing: when does the title appear and when is the menu shown?
STARTUP = [('wait', 2000), ('snap', 't02')] + sum(
    ([('wait', 2000), ('snap', 't%02d' % (2 * i))] for i in range(2, 11)), []) + [
    ('tap', 'escape'), ('wait', 1500)]

# Continue tour (Phase 6): visual_exe.sh writes OB_SAVE as content/sav.sav first.
# Menu "continue" is one item below "start". Then the level intro banner, the
# level, pause, and snaps every 2.5 s while the idle player dies (falls, time-out
# or forced scroll): death banners, GAME OVER, stats and CONTINUE?. Return after
# c12 and c16 leaves GAME OVER and the stats (in a level it only pauses).
CONT = [
    ('wait', 18000), ('snap', 'title'),
    ('tap', 'down'), ('wait', 300), ('snap', 'menu-continue'),
    ('tap', 'return'), ('wait', 1000), ('snap', 'intro'),
    ('wait', 2500), ('snap', 'level'),
    ('tap', 'return'), ('wait', 800), ('snap', 'pause'),
    ('tap', 'return'), ('wait', 300),
] + sum(([('wait', 2500), ('snap', 'c%02d' % i)] + ([('tap', 'return')] if i in (12, 16) else [])
         for i in range(1, 25)), []) + [
    ('tap', 'escape'), ('wait', 1000), ('tap', 'escape'), ('wait', 1000), ('tap', 'escape'), ('wait', 1500)]

STEP_SETS = {'tour': TOUR, 'startup': STARTUP, 'cont': CONT}


def main():
    out = sys.argv[sys.argv.index('--out') + 1]
    exe = sys.argv[sys.argv.index('--exe') + 1]
    steps = STEP_SETS[sys.argv[sys.argv.index('--steps') + 1]] if '--steps' in sys.argv else TOUR
    if not os.path.isdir(out):
        os.makedirs(out)
    if wingdi.find_window(TITLE):
        raise SystemExit('another "%s" window is open; close it first' % TITLE)
    proc = subprocess.Popen([exe], cwd=os.path.dirname(exe))
    hwnd = None
    for _ in range(300):
        hwnd = wingdi.find_window(TITLE)
        if hwnd:
            break
        time.sleep(0.05)
    if not hwnd:
        proc.kill()
        raise SystemExit('no game window after 15 s')
    print 'WINDOW'
    sys.stdout.flush()
    log = open(os.path.join(out, 'steps.txt'), 'w')
    t0 = time.time()
    try:
        for kind, arg in steps:
            log.write('%d %s %s\n' % (int((time.time() - t0) * 1000), kind, arg))
            if kind == 'wait':
                time.sleep(arg / 1000.0)
            elif kind == 'tap':
                wingdi.post_key(hwnd, arg, True)
                time.sleep(0.05)
                wingdi.post_key(hwnd, arg, False)
                time.sleep(0.05)
            elif kind in ('down', 'up'):
                wingdi.post_key(hwnd, arg, kind == 'down')
            elif kind == 'snap':
                ack = os.path.join(out, arg + '.ack')
                print 'SNAP ' + arg
                sys.stdout.flush()
                for _ in range(600):
                    if os.path.exists(ack):
                        break
                    time.sleep(0.05)
                else:
                    raise SystemExit('no ack for ' + arg)
        for _ in range(100):
            if proc.poll() is not None:
                break
            time.sleep(0.05)
    finally:
        log.close()
        if proc.poll() is None:
            proc.kill()
            print 'KILLED'
    print 'EXIT %r' % (proc.returncode,)

main()
