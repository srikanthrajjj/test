# Floppy FC

One-button floppy football for Android. Jump, kick, flop, score. A crazy new rule after every goal.

## Get the APK
- Every push to the `football3d` branch builds a new APK on GitHub Actions.
- Download `FloppyFC.apk` from the **Releases** page (tag `football3d-<build number>`), or from the `football3d-apk` branch.
- On the phone: open the file, allow "install unknown apps", install.

## How to play
- **1 player:** tap anywhere. Your 2 red players jump and kick. Hold for a longer kick.
- **2 players:** one phone. Left half is red, right half is blue.
- **Perfect kick:** tap just as the ball reaches your foot for a rocket shot.
- First to 5 goals wins.

## Crazy rules (a new one after every goal)
Classic, Moon Gravity, Giant Ball, Ice Pitch, Tiny Goals, Big Heads, Two Balls, Bouncy Castle.

## Viral features
- Slow-mo replay after every goal, with funny captions (OWN GOAL, ROCKET KICK, HEADER, ...).
- **Share clip:** makes a vertical 9:16 MP4 (about 8 seconds) of the goal with the score and the game name on it.
  Share it straight to Reels, TikTok, Shorts or WhatsApp, or save it to the gallery (Movies/FloppyFC).

## Code
- `web/src/physics.js`: the floppy players, ball, goals, CPU and crazy rules (planck.js, a Box2D port).
- `web/src/actors.js`: the cartoon players (random hair, skin, moustache).
- `web/src/stage.js`: the stadium.
- `web/src/main.js`: game flow, controls, camera, replays and clip making.
- `web/src/clip.js`: MP4 encoding (WebCodecs + mp4-muxer) and hand-off to Android.
- `android/`: a small Android app that runs the game full screen. `ClipBridge.java` shares or saves clips.

## Change the game
1. `cd web && npm install`
2. Edit files in `web/src/`
3. `npm run build` (copies the game into `android/app/src/main/assets/game`)
4. Commit and push. GitHub builds the new APK.

Note: the app is signed with a test key stored in the repo, so new builds install over old ones. Use a private key before going to the Play Store.
