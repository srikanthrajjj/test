# Football 3D (prototype)

A 3D football game for Android. First step: a stadium, a pitch and one player you control.

## Get the APK
- Every push to this branch builds a new APK on GitHub Actions.
- Download it from the **Releases** page (tag `football3d-<build number>`), or from the `football3d-apk` branch.
- On the phone: open the file, allow "install unknown apps", install.

## How to play
- Drag on the left side of the screen to run. The ball sticks to your feet when you touch it.
- Hold **SHOOT** to charge power, let go to kick. Light aim help points shots at the goal you face.
- Hold **SPRINT** to run faster.
- Works in portrait and landscape.

## What is inside
- `web/`: the game, written with three.js. `src/main.js` is all the game code.
- `web/src/player.glb`: the player model (Xbot from the three.js examples, made with Mixamo). It has idle, walk and run animations. The kick and celebration are added in code. The kit colours are painted in a shader, so you can drop in any other Mixamo style GLB as `player.glb`.
- `android/`: a small Android app that shows the game full screen in a WebView. Fully offline.

## Change the game
1. `cd web && npm install`
2. Edit `web/src/main.js`
3. `npm run build` (copies the game into `android/app/src/main/assets/game`)
4. Commit and push. GitHub builds the new APK.

Note: the app is signed with a test key stored in the repo, so new builds install over old ones. Use a private key before going to the Play Store.
