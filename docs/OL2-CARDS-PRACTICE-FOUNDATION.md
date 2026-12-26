# OL2 Cards — session-only practice foundation (inactive)

Predecessor: PR #210, `e8537b5da3fa02f8cf6c578476ac3ff795c50db1`. Prepare the requested Cards feature while original shared Chart UI awaits live acceptance. Existing Cards depends on persistent ratings, mixed buckets and legacy media; do not mount that view for a restricted learner without separately reviewed permission and data handling.

The pure ES module accepts only an explicitly cards-enabled ready view published by the future verified controller and a synchronous current-view predicate. It presents one usable word at a time, native → English or English → native, flip, previous/next and restart. Blank translations are excluded. Identity, generation, exact permission revision, membership, word changes and controller currentness are checked; close or failed currentness permanently invalidates the session. No network, storage, rating or progress write, media request, global listener or source flag. The live app does not import the module, and its `cardsAllowed` field does not yet exist. The helper does not establish authorization or prevent use of already-delivered text.

## Next integration gate

Reuse original Header Cards tab and original card styling. Derive `cardsAllowed` only from a fresh verified explicit `cards` grant, with separately reviewed backend/admin grant contract. Bind the callback to the existing action-current fence and clear the session on tab exit, topic/account/revision changes, permission rechecks, disconnect or logout. Add actual-app desktop/mobile tests of currentness and absence of unapproved features. Persistent rating buckets, learner audio, media, autoplay, translated meaning, history and offline packs are outside this foundation. Do not expose Cards via Chart-only grants. Keep Rena inactive; no hosted changes or activation. PR #209 remains superseded.

## Validation

Run `node --test tools/tests/ol2-card-practice.test.mjs`. Synthetic tests do not establish browser rendering, grant issuance or hosted acceptance.
