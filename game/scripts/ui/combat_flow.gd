class_name CombatFlow
extends RefCounted
## 战斗会话从主壳拆出来的判定：未结算的战报接着演，已结算的才盖奖励。
## 内容版本变了就重拉 /content/current。

static func should_resume(session: Dictionary) -> bool:
	var result = session.get("result")
	return typeof(result) != TYPE_DICTIONARY or not (result as Dictionary).has("battle")

static func content_changed(state: Dictionary, content: Dictionary) -> bool:
	if content.is_empty():
		return false
	return int(state.get("contentVersion", 0)) != int(content.get("version", 0))
