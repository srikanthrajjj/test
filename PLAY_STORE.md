# TraceAR: Play Store kit

## 1. Before you publish (do these once)

1. **Make the code private.** It is now in the public `test` repo. Create a private repo `TraceAR`, tell Claude, and it moves the code there.
2. **Add the signing key to GitHub** (repo > Settings > Secrets and variables > Actions > New secret). Add 4 secrets from `SECRETS.txt`:
   - `TRACEAR_KEYSTORE_BASE64` (paste all of `keystore-base64.txt`)
   - `TRACEAR_KEYSTORE_PASSWORD`
   - `TRACEAR_KEY_ALIAS`
   - `TRACEAR_KEY_PASSWORD`
3. **Re-run the build.** It then makes a Play-ready `TraceAR.aab` signed with your key.
4. **Back up `tracear-upload.jks` and `SECRETS.txt`** somewhere safe (Google Drive + a USB stick). Never share them.

## 2. Play Console setup

- Create app > name `TraceAR`, App, Free.
- Turn on **Play App Signing** (default). Upload `TraceAR.aab`.
- Personal developer accounts created after 13 Nov 2023 must run a **closed test with at least 12 testers for 14 days** before production.
- Category: **Art & Design**. Content rating questionnaire: no violence, no user content shared, no ads.
- Target audience: 13+ (simplest; avoids Families policy).

## 3. Store listing

**App name:** TraceAR: Trace & Sketch

**Short description (80 max):**
Trace any picture onto paper or walls with your camera. Learn to draw.

**Full description:**
Turn any picture into a drawing guide.

TraceAR shows your picture on top of the camera so you can trace it by hand on paper, a sketchbook or a wall.

HOW IT WORKS
- Pick any picture from your phone
- Point at your paper. TraceAR finds the 4 corners and fits the picture exactly
- It locks on and follows the paper as you move
- Make the picture lighter or darker and start tracing

FOR WALLS AND MURALS
- Tap Manual and drag the 4 corners to the area you want
- Lock it and trace big pictures on walls

MORE
- Line art mode turns photos into outlines
- Rotate the picture in 90° steps
- Flashlight for dark rooms
- Works offline. No account. No ads.

Your pictures never leave your phone.

## 4. Privacy policy (host this text at a public link)

> **TraceAR Privacy Policy**
> TraceAR uses your camera only to show the live view on your screen while you trace. Camera frames are processed on your device and are never saved, uploaded or shared. Pictures you pick are opened only on your device. TraceAR does not collect, store or share any personal data, has no ads and no analytics. Contact: (your email).

Free ways to host it: Google Sites, or a GitHub Pages page in your new repo.

## 5. Data safety form

- Does the app collect or share user data? **No**
- Camera: used on device only, not collected.

## 6. Graphics checklist

- App icon 512×512: `icon-512.png` (done)
- Feature graphic 1024×500: `feature-graphic-1024x500.png` (done)
- Phone screenshots: **at least 2** (take them on your phone while tracing: auto fit, locked, line art)

## 7. Technical status

- Target SDK 36 (Android 16), min SDK 26 (Android 8)
- 16 KB page size: verified by the build on every native library
- Photo picker (no storage permission), camera is the only permission
- Edge-to-edge and predictive back ready
