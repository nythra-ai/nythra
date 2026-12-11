-- "Delete everything from this browser" leaves a tombstone (no personal data: a hashed cookie and a time),
-- so a cost that arrives after the deletion (a task still finishing its AI call) is recorded without
-- pointing at the browser. The daily clean-up removes tombstones after 90 days like any unseen browser.
ALTER TABLE browsers ADD COLUMN deleted_at INTEGER;
