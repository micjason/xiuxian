extends GutTest
## 飞剑传书列表筛选：未领、分类，过期文案。

const MailBox = preload("res://scripts/ui/mail_box.gd")


func test_unclaimed_filter_skips_claimed_and_expired() -> void:
	var letters: Array = [
		{"id": "a", "category": "reward", "hasAttachments": true, "claimed": false, "expired": false},
		{"id": "b", "category": "system", "hasAttachments": false, "claimed": false, "expired": false},
		{"id": "c", "category": "compensation", "hasAttachments": true, "claimed": true, "expired": false},
		{"id": "d", "category": "reward", "hasAttachments": true, "claimed": false, "expired": true},
	]
	var unclaimed: Array = MailBox.filtered(letters, "unclaimed")
	assert_eq(unclaimed.size(), 1)
	assert_eq(str((unclaimed[0] as Dictionary).get("id")), "a")
	var rewards: Array = MailBox.filtered(letters, "reward")
	assert_eq(rewards.size(), 2)
	assert_eq(MailBox.filtered(letters, "all").size(), 4)


func test_expired_label_trusts_the_server_flag() -> void:
	assert_eq(MailBox.expire_label("2020-01-01T00:00:00Z", true), "已过期")
	assert_eq(MailBox.expire_label("", false), "")
