# Hazie Thoughts Home media binding — release draft

No actual media, storage configuration or credentials are part of this PR. The live Home was already redesigned but never received a clip. This standalone patch uses a fixed public bucket and exact two approved filenames, one explicitly chosen at a time, default off.

Set the following **server-only** environment values only after independent asset authorization, upload, public-read scope and verification. No `NEXT_PUBLIC` variables. No setting changes in this PR.

- VQ_HOME_PODCAST_ASSET_BASE: https://uowearboulykfcwnuirn.supabase.co/storage/v1/object/public/vq-podcast/
- VQ_HOME_PODCAST_ACTIVE: nba or nfl; unset to disable
- VQ_HOME_PODCAST_APPROVED_AT and VQ_HOME_PODCAST_EXPIRES_AT: confirmed ISO UTC authorization window
- VQ_HOME_PODCAST_NBA_MEDIA: exact above base plus hazie-nba-f4e4cc96.mp4 (26.8 s)
- VQ_HOME_PODCAST_NFL_MEDIA: exact above base plus hazie-nfl-b583cc41.mp4 (18 s)
- VQ_HOME_PODCAST_NBA_CAPTIONS / VQ_HOME_PODCAST_NFL_CAPTIONS: if supplied, corresponding exact basename plus .vtt. NBA has verified burned-in captions, no duplicate overlay. NFL must have verified VTT or VQ_HOME_PODCAST_NFL_BURNED_IN=1 only after a reviewer confirms complete burned-in captions.
- VQ_HOME_PODCAST_NBA_POSTER / VQ_HOME_PODCAST_NFL_POSTER: optional exact corresponding basename plus .jpg after verified rights/public read. No poster required.
- CTA is "More from Hazie Thoughts", linking the supplied channel, NOT claiming an exact episode page.

Asset checks before enabling: correct content hashes, exact duration and near-16:9 aspect, H.264/AAC browser compatibility, caption accuracy and no unexpected content; HTTP media/VTT MIME, byte-range 206, cross-origin anonymous CORS for both resources when a remote VTT is used; no signing token in rendered page. Review at 390/430/1440 including actual iPhone where available: no clip when off, muted inline playback with controls, pause stays paused, unmute only by user, reduced motion/data saver, hidden-page pause, error/blocked playback, no duplicate captions, board immediately following hero and links unaffected. Verify the actual exact serving SHA. No production DB/RPC changes.

Rollback: unset active selection and redeploy the reviewed prior version or this safe default. The expiry/config hides the hero but does not revoke direct public object URLs, nor guarantee an open tab has refreshed. If rights withdrawn, remove the public objects and verify direct URL/CDN invalidation separately under authorized operator control. No real asset upload or activation occurred here.

Synthetic fixture only: reused the prior offline 640×360, 8-second synthetic test asset to retain 16:9 negative/positive media controls; it is not actual Hazie media.
