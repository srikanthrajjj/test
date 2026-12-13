# Street King: Fix My City

A realistic 3D endless rider set on a Bengaluru street, for Android. Ride a classic motorcycle through rush-hour traffic, photograph potholes, file an RTI and chase the (fictional) corrupt contractor "Tender Tiger" to expose a road scam.

## Play

Download `StreetKing.apk` from the latest `street-king-*` release (or the `street-king-apk` branch) and install it on your Android phone.

- Swipe left or right: change lane
- Swipe up: hop (speed breakers, potholes)
- Swipe down: brake
- Ride in the lane **next to** a pothole to report it. Riding into one costs bike health.
- 8 reports file an RTI. Then chase the SUV and grab 5 dropped files to bust him.

## Build

- `web/`: the game (three.js). `cd web && npm ci && npm run build` writes `android/app/src/main/assets/game`.
- `android/`: a WebView wrapper. GitHub Actions builds the APK on every push to `street-king`.

All characters and events are fictional. See CREDITS.md for model and texture licences.
