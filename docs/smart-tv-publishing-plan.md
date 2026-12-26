# The Joes Christmas | Smart TV publishing plan

Planning baseline · 26 December 2026 · No store submission or device certification yet

**Publish first on Google Play for compatible [Android TV and Google TV](https://developer.android.com/training/tv/publishing/distribute) devices.** Keep phones as controllers. Offer a short web address for TVs with a tested browser and keep HDMI or compatible screen mirroring available for older sets. Other TV operating systems need their own distribution plans.

**What a family should experience**

Open the app → select **Start a party** with the remote → see a QR code and short room code → join from iPhone or Android browsers → play → see scores → start another game. No laptop, phone install or account should be needed for hosted play. The TV should explain up front that each player needs a phone and internet access. Most games need two players, some need three or four, and a room holds up to 24.

## 1. Prove the experience before building every package

| Milestone | Work | Evidence needed to proceed |
| --- | --- | --- |
| Baseline and prototype | Preserve the current family edition. Make a reproducible release snapshot on Node 22 or 24. Test one TV remote, two phones, **One More Present** and **Snowball Fight** in an Android TV prototype. | A household can play a full round of both games and return to the lobby. Record focus, sound, latency and memory on a low-cost physical TV device. |
| Private rooms | Build the hosted service and browser entry point below. | Two TVs in different homes run different games at the same time. Scores, drawings, controls and reconnects stay in the right rooms. |
| TV beta | Complete remote support, compatibility work, public content review and Android packaging. | A signed build installed from the Play test track passes the device checklist below. |
| Google Play launch | Complete closed testing and TV review. Start in a small set of supported markets. | Confirm a fresh store install and completed party on real hardware. Expand after checking crashes, room joins, reconnects and support requests. |
| Further stores | Reuse the tested game service and TV screens wherever the platform allows. | Certify each package separately. Publish a list of tested models, versions, regions and fallbacks. |

Allow **4–6 engineering weeks** for one experienced developer to reach an Android TV beta, assuming the existing web renderer performs well and test hardware is available. Re-estimate after the two-game prototype. Store review, any required closed test, and additional platforms are separate. Start developer account verification and tester recruitment in parallel.

## 2. Make public play safe for separate households

The current [server](../server.js) creates one in-memory `Party` and shares a host key for remote access. The existing [home setup](../HOW_TO_RUN.md) works with a computer running Node. Pointing all store installs at today's hosted lobby would put unrelated households together.

- [ ] Compare the [upstream multi-room implementation](https://github.com/michaelshimeles/ugly-sweater-party/blob/main/server.js) with this edition. Reuse room routing and cleanup where compatible. Keep local games, scoring and same-Wi-Fi play intact. Upstream still uses a shared administrator key.
- [ ] On **Start a party**, create an isolated room on a stable HTTPS and secure WebSocket service. Give the TV a private, expiring host session. Put only the player invite in the QR code. Provide manual code entry for people without a camera. Never ship a shared host key.
- [ ] Scope [phone reconnects](../public/play.js), TV admin selection, drawings, cached drafts and scores to the room. Let the host approve or change the phone admin, lock the room, remove players and end the party. Expire abandoned rooms and discard their data.
- [ ] Keep one authoritative game process per room. Cap the pilot at measured capacity. Before scaling, route everyone in a room to the same process. Drain active rooms before updates and test restart recovery to the last completed round. Show a clear recovery screen if a live round is lost.

## 3. Turn the big screen into a TV app

- [ ] Reuse the [Preact TV screen](../public/host.js) inside a full-screen Kotlin Android TV app with an in-app WebView. Bundle the tested TV assets and configure the service address explicitly. [Today's WebSocket client](../public/shared.js) assumes the page and server share an origin. Keep the phone site hosted and version the client/server protocol.
- [ ] Use arrows, OK and Back for every TV action. Give the first usable button visible focus, restore focus after scene changes, skip disabled choices and let Back close overlays, leave a party safely and return home. Replace pointer-only actions and Space shortcuts. Support remote-controlled audio, mute on backgrounding and restore the room on resume.
- [ ] Include a short remote-playable practice round so a reviewer or solo user can try the game before pairing phones. Describe multiplayer requirements in the listing and review notes. Verify the phone-controller flow with Play review before broad rollout. [TV controls](https://developer.android.com/training/tv/get-started/controllers) · [TV games](https://developer.android.com/training/tv/games)
- [ ] Test the lobby with all 16 game tiles and 24 names. Use readable text, safe margins and a large QR code. Provide text cues if narration is unavailable, reduced effects for slow devices and fallbacks for modern CSS, canvas sizing, audio and JavaScript features. At the browser entry point, show an alternate way to play if the TV cannot run the game.

## 4. Google Play submission checklist

- [ ] Confirm the publisher, title, package ID, countries, age groups, support contact and pricing before creating the listing. Proposed initial scope is private invite-only rooms with no ads or purchases. Keep personal greetings and names in the private edition. Review third-party names such as “Wordle Race,” asset permissions, font and dictionary notices and the [upstream MIT notice](https://github.com/michaelshimeles/ugly-sweater-party/blob/main/LICENSE).
- [ ] Declare a TV launcher activity, Leanback, game category, internet and landscape support. Make touch and other phone hardware optional. Follow [TV quality requirements](https://developer.android.com/develop/adaptive-apps/quality-guidelines/tv-app-quality) including minimum SDK ≤31, 32- and 64-bit support and 16 KB page compatibility. Use a current stable target SDK and recheck the [TV submission floor](https://developer.android.com/google/play/requirements/target-sdk), currently API 34. Test the oldest version actually offered.
- [ ] Prepare a 320×180 launcher banner with the title and at least a 160×160 xhdpi launcher icon. Separately prepare the Play icon, feature graphic, TV banner and unaltered high-resolution TV screenshots of the lobby and gameplay. Mention Android TV, phones, internet and player counts. [Listing assets](https://support.google.com/googleplay/android-developer/answer/9866151)
- [ ] Inventory names, tokens, drawings, typed answers, diagnostics and retention across TV, phone and server. Publish the privacy policy in the app and listing. Complete [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469), audience, ads, access and content rating declarations. Give reviewers exact steps to join a fresh room with two phones.
- [ ] Review [Families rules](https://support.google.com/googleplay/android-developer/answer/9893335) and [user-generated content rules](https://support.google.com/googleplay/android-developer/answer/9876937) before enabling free text or drawings. Plan adult controls, safety reminders, terms, moderation, reporting and blocking. If safeguards are pending, launch with preset nicknames and curated choices and withhold affected games from the public build. Match the listing to what ships.
- [ ] Configure Play App Signing, protect the upload key, generate the signed Android App Bundle and opt into Android TV in [Play Console](https://developer.android.com/training/tv/publishing/distribute). Run internal and closed tests. For [personal accounts created after 13 November 2023](https://support.google.com/googleplay/android-developer/answer/14151465), maintain at least 12 continuously opted-in closed testers for 14 consecutive days before applying for production access. Confirm account status in Console.

## 5. Release tests

| Check | Pass condition |
| --- | --- |
| Game rules | At planning time, 190 of 191 unit tests passed on Node 22 and 24. The [removal test](../test/game.test.js#L190) pops 15 guests from a list of 14. Derive cases and guest count from the [16-game registry](../game.js) and rerun `npm test` until all pass. |
| Browser coverage | Use Node 24 and Chrome. Run `npm run e2e` and include the standalone [Whispers](../test/whispers-browser.mjs), [Rescue](../test/rescue-browser.mjs) and [Bible games](../test/bible-browser.mjs) scripts in the [release suite](../test/all.sh). Verify every advertised game. |
| Real TV devices | Test an Android TV emulator, a physical low-memory Android TV device and a current Google TV device. Check 720p, 1080p and 4K output, cold launch, updates, QR readability from the sofa, sound, remote focus, Back, sleep and wake. No clipping, stuck screens or lost controls. |
| Real phones and load | Use iOS Safari and Android Chrome over Wi-Fi and cellular. Test 2, 3, 4 and 24 players, full-room refusal, admin departure and phone lock. Run simultaneous rooms for an hour with simulated extra players. No leaked private answers, duplicate scores, mixed rooms or crashes. |
| Recovery and operations | Drop connectivity, restart the server and roll back a test build. Confirm rejoining, expiry and the documented recovery screen. Track join success, disconnects and crashes without recording player content. Stop expansion on room mixing, unrecoverable sessions or repeat crashes. |

## 6. Reach beyond Google Play

| Platform | Route after the shared TV experience works |
| --- | --- |
| Other TVs and older sets | Offer the hosted TV link in compatible browsers. For unsupported browsers use a laptop over HDMI, compatible screen mirroring or a supported Google TV streaming device on an HDMI input. Test each method before recommending it for a particular model. |
| Samsung Tizen | Package a signed web app as `.wgt`, test Smart Remote and older [web engines](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html), then submit through [TV Seller Office](https://developer.samsung.com/tv-seller-office/application-publication-process.html). Begin [partnership checks](https://developer.samsung.com/tv-seller-office/faq/tv-seller-office-membership.html) early for markets outside the US. |
| LG webOS | Build a [webOS web app](https://webostv.developer.lge.com/develop/getting-started/web-app-types) as an `.ipk`. Test Magic Remote pointer and arrows. Supply the UX walkthrough and completed test checklist to [LG Seller Lounge](https://webostv.developer.lge.com/distribute/app-approval-process). |
| Amazon Fire TV | Adapt the Android app for [Fire OS](https://developer.amazon.com/docs/fire-tv/faq-general) and test the Amazon Appstore build. Budget separately for [Vega OS VPKG](https://developer.amazon.com/docs/app-submission/release-notes) devices. |
| Roku and Apple TV | Validate demand and game eligibility before funding separate [Roku SceneGraph/BrightScript](https://developer.roku.com/dev/docs/getting-started) and [tvOS App Store](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-workflow/) clients. Reuse the room service and phone controllers. |

Record the model, OS, browser or WebView version, app version, market, test date and result for each supported device. A store approval alone does not establish compatibility with every TV.
