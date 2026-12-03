class_name NewbieGuide
extends RefCounted
## 首局引导的文案和“走到这一页算完成当前步”。进度存在服务器，这里不改战斗结果。

const COPY := {
	"cultivate": {"title": "修为会自己涨", "body": "看上面的修为条。放着也会增加，不用一直点。", "target": "cultivation"},
	"adventure": {"title": "去打第一关", "body": "点下面的历练，挑战炼气第一关。", "target": "adventure"},
	"report": {"title": "看这场结果", "body": "战斗结束能看到掉了什么。接着去背包，穿上或者分解。", "target": "bag"},
	"bag": {"title": "穿上或分解", "body": "穿上装备会变成战力。不需要的可以分解成材料。", "target": "bag"},
	"breakthrough": {"title": "够了再突破", "body": "修为和关卡都够时，点中间的突破。", "target": "breakthrough"},
	"cave": {"title": "洞府以后再用", "body": "洞府可以种药、炼丹。现在知道入口就行，不必马上种。", "target": "cave"},
}


static func copy(step: String) -> Dictionary:
	var found: Variant = COPY.get(step, {})
	return found if typeof(found) == TYPE_DICTIONARY else {}


static func page_completes(step: String, page: String) -> bool:
	match step:
		"cultivate":
			return page == "adventure"
		"adventure":
			return page == "battle"
		"report":
			return page == "bag"
		"breakthrough":
			return page == "breakthrough"
		"cave":
			return page == "cave"
		_:
			return false


static func breakthrough_extra(state: Dictionary) -> String:
	var breakthrough: Variant = state.get("breakthrough", {})
	if typeof(breakthrough) != TYPE_DICTIONARY:
		return ""
	var info: Dictionary = breakthrough
	var gate: Variant = info.get("requiredStage", null)
	if typeof(gate) == TYPE_DICTIONARY and not bool((gate as Dictionary).get("cleared", false)):
		var gate_info: Dictionary = gate
		var name := str(gate_info.get("name", gate_info.get("bossName", "这一关")))
		return "先击败%s。" % name
	var cost := float(info.get("cost", 0))
	if cost > 0.0 and float(state.get("cultivation", 0)) < cost:
		return "修为还没攒够。"
	if str(info.get("nextSlug", "")).is_empty():
		return ""
	return "现在可以点中间的突破。"
