# Hazie Thoughts Home media binding — release draft

No actual media, storage configuration or credentials are part of this PR. The live Home was already redesigned but never received a clip. This standalone patch uses a fixed public bucket and one of the per-sport exact approved asset versions, at most two manually selectable clips with one player, default off.

Set the following **server-only** environment values only after independent asset authorization, upload, public-read scope and verification. No `NEXT_PUBLIC` variables. No setting changes in this PR.

- VQ_HOME_PODCAST_ASSET_BASE: https://uowearboulykfcwnuirn.supabase.co/storage/v1/object/public/vq-podcast/
- VQ_HOME_PODCAST_ACTIVE: nba or nfl; unset to disable. For the two-clip set, use nba initially.
- VQ_HOME_PODCAST_PLAYLIST: 1 to allow the separately qualified NFL clip after NBA; unset to preserve a single clip. No automatic rotation or autoplay of the next clip without a deliberate Next tap. Missing or unverified NFL hides Next entirely.
- VQ_HOME_PODCAST_APPROVED_AT and VQ_HOME_PODCAST_EXPIRES_AT: confirmed ISO UTC authorization window, maximum seven days (168 hours). Both share the same window.
- VQ_HOME_PODCAST_NBA_MEDIA: exact above base plus hazie-nba-f4e4cc96.mp4 (older) or hazie-nba-6e63b5a6.mp4 (cleaned, 26.8 s)
- VQ_HOME_PODCAST_NFL_MEDIA: exact above base plus hazie-nfl-b583cc41.mp4 (older) or hazie-nfl-fe5ddaaa.mp4 (cleaned, 18 s) or hazie-nfl-14da26c0.mp4 (subtitle-background correction, 18 s)
- VQ_HOME_PODCAST_NBA_CAPTIONS / VQ_HOME_PODCAST_NFL_CAPTIONS: if supplied, corresponding exact basename plus .vtt. NBA has verified burned-in captions, no duplicate overlay. NFL must have verified VTT or VQ_HOME_PODCAST_NFL_BURNED_IN=1 only after a reviewer confirms complete burned-in captions.
- VQ_HOME_PODCAST_NBA_POSTER / VQ_HOME_PODCAST_NFL_POSTER: optional exact corresponding basename plus .jpg after verified rights/public read. No poster required for the earlier versions. The subtitle-background-corrected NFL asset **requires** its matching hazie-nfl-14da26c0.jpg poster, VQ_HOME_PODCAST_NFL_BURNED_IN=1, and no NFL_CAPTIONS/VTT configured (avoid duplicate captions). If a poster or VTT is configured, it must match the exact selected media basename; mixed versions fail closed.
- Compact title includes both creator and show: Hazie Thoughts × High Codes · NBA/NFL. No duplicate brand pill or footer duration.
- CTA is "More from Hazie Thoughts", linking the supplied channel, NOT claiming an exact episode page.

Asset checks before enabling: correct content hashes, exact duration and near-16:9 aspect, H.264/AAC browser compatibility, caption accuracy and no unexpected content; HTTP media/VTT MIME, byte-range 206, cross-origin anonymous CORS for both resources when a remote VTT is used; no signing token in rendered page. Review at 390/430/1440 including actual iPhone where available: no clip when off, audible inline autoplay where browser allows, muted fallback only after real policy denial, explicit device mute/unmute remembered across Next/reload, pause stays paused, reduced motion/data saver, hidden-page pause, error/blocked playback, no duplicate captions or app brand overlay, reserved controls/status entirely below fixed 16:9 frame, bounded metadata load and explicit Retry, one time readout and no duplicate footer duration, board immediately following hero and links unaffected, one mounted video, NBA first, manual Next/Previous, focus restored, explicit sound/mute preference retained, explicit pause/reduced-motion preserved, no automatic cycling. Verify the actual exact serving SHA. No production DB/RPC changes.

Rollback: unset active selection and redeploy the reviewed prior version or this safe default. The expiry/config hides the hero but does not revoke direct public object URLs, nor guarantee an open tab has refreshed. If rights withdrawn, remove the public objects and verify direct URL/CDN invalidation separately under authorized operator control. No real asset upload or activation occurred here.

Synthetic fixture only: reused the prior offline 640×360, 8-second synthetic test asset to retain 16:9 negative/positive media controls; it is not actual Hazie media.

Subtitle-background correction (Dec. 29): authorized asset candidate `hazie-nfl-14da26c0.mp4`, SHA-256 `14da26c0a8b2fad845cbe3d4e1796bebe17d7caeae70ebc32e8dacc636f80681`, 960×540 H.264/AAC, 18.0 seconds, audio stream bit-identical to prior render per media review. Keep both older NFL versions in the exact allowlist for rollback. This code change does not upload either object or activate the release. Verify the actual immutable public MP4/poster and no VTT duplication independently before switching media settings; preserve the existing authorization timestamps and expiry.
