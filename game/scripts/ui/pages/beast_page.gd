class_name BeastPage
extends Control
## 灵宠。上阵、注灵、塑魂、灵棺和穿装备都由服务器决定。

signal closed
signal act_requested(path: String, body: Dictionary)

var _box: VBoxContainer

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	_fill_screen()
	visibility_changed.connect(_fill_screen)
	var dim := ColorRect.new()
	dim.color = Color(0.05, 0.03, 0.02, 0.72)
	MainTheme.fill_parent(dim)
	dim.gui_input.connect(func(event: InputEvent) -> void:
		if event is InputEventMouseButton and (event as InputEventMouseButton).pressed:
			_close())
	add_child(dim)
	var margin := MarginContainer.new()
	MainTheme.fill_parent(margin)
	margin.add_theme_constant_override("margin_left", 48)
	margin.add_theme_constant_override("margin_right", 48)
	margin.add_theme_constant_override("margin_top", 150)
	margin.add_theme_constant_override("margin_bottom", 120)
	add_child(margin)
	var panel := PanelContainer.new()
	panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.add_theme_stylebox_override("panel", QSkin.custom(UiTokens.Q_CARD, UiTokens.Q_COCOA, 4, 28, 4, 28, 24))
	margin.add_child(panel)
	var column := VBoxContainer.new()
	column.size_flags_vertical = Control.SIZE_EXPAND_FILL
	column.add_theme_constant_override("separation", 12)
	panel.add_child(column)
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	column.add_child(scroll)
	_box = VBoxContainer.new()
	_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_box.add_theme_constant_override("separation", 12)
	scroll.add_child(_box)
	var back := QKit.button("离开", "g", 72, 28)
	back.pressed.connect(_close)
	column.add_child(back)


func _fill_screen() -> void:
	if not is_inside_tree():
		return
	MainTheme.fill_parent(self)


func show_status(data: Dictionary) -> void:
	_fill_screen()
	for child in _box.get_children():
		child.queue_free()
	_box.add_child(UiKit.label("灵宠", 40, UiTokens.TEXT))
	if not bool(data.get("unlocked", false)):
		var locked := UiKit.wrap_label("到%s后才能收灵宠。上阵三只，其余随行，也给一部分属性。" % str(data.get("needRealm", "筑基")), 30, UiTokens.TEXT)
		locked.custom_minimum_size = Vector2(900, 0)
		_box.add_child(locked)
		return
	var rules: Dictionary = data.get("rules", {}) if typeof(data.get("rules", null)) == TYPE_DICTIONARY else {}
	var summary := "魂火 %d    阴气 %d    灵棺 %d 级\n上阵属性全算，随行按 %d%%。每 %d 次普攻，上阵的灵宠轮流放一次技能。塑魂不退。" % [int(data.get("soulFire", 0)), int(data.get("yinQi", 0)), int(data.get("coffinLevel", 1)), int(rules.get("benchPercent", 40)), int(rules.get("castEveryAttacks", 6))]
	var head := UiKit.wrap_label(summary, 28, UiTokens.TEXT)
	head.custom_minimum_size = Vector2(900, 0)
	_box.add_child(head)
	var claim := "今日魂火已收" if bool(data.get("soulClaimed", false)) else "收今日魂火"
	_button(claim, "/api/v1/me/beasts/claim-soul", {})
	_button("寻宠（%d 灵石，剩 %d 次）" % [int(rules.get("seekCost", 40)), int(data.get("seekLeft", 0))], "/api/v1/me/beasts/seek", {})
	_button("换 1 阴气（%d 灵石，剩 %d）" % [int(rules.get("yinPrice", 30)), int(data.get("yinLeft", 0))], "/api/v1/me/beasts/buy-yin", {})
	_button("升级灵棺", "/api/v1/me/beasts/coffin-upgrade", {})
	var beasts: Array = data.get("beasts", []) if typeof(data.get("beasts", null)) == TYPE_ARRAY else []
	for item in beasts:
		if typeof(item) == TYPE_DICTIONARY:
			_beast(item, data)
	_unowned(data, beasts)


func _beast(row: Dictionary, data: Dictionary) -> void:
	var beast_id := str(row.get("id", ""))
	var place := "随行"
	var deployed: Variant = row.get("deployed", null)
	if typeof(deployed) == TYPE_INT or typeof(deployed) == TYPE_FLOAT:
		place = "上阵 %d" % int(deployed)
	var coffin := "，在灵棺里" if bool(row.get("inCoffin", false)) else ""
	var text := "%s · %s%s · %s · %d星/%d\n境界 %d/%d  攻 %d  防 %d  血 %d\n%s：%s" % [str(row.get("name", "")), str(row.get("qualityName", "")), coffin, place, int(row.get("star", 0)), int(row.get("maxStar", 5)), int(row.get("realmOrder", 0)), int(row.get("realmCap", 0)), int(row.get("attack", 0)), int(row.get("defense", 0)), int(row.get("hp", 0)), str(row.get("skillName", "")), str(row.get("skillText", ""))]
	var line := UiKit.wrap_label(text, 26, UiTokens.TEXT)
	line.custom_minimum_size = Vector2(900, 0)
	_box.add_child(line)
	_button("上阵 1", "/api/v1/me/beasts/deploy", {"beastId": beast_id, "slot": 1})
	_button("上阵 2", "/api/v1/me/beasts/deploy", {"beastId": beast_id, "slot": 2})
	_button("上阵 3", "/api/v1/me/beasts/deploy", {"beastId": beast_id, "slot": 3})
	_button("撤下", "/api/v1/me/beasts/deploy", {"beastId": beast_id, "slot": 0})
	_button("放入灵棺" if not bool(row.get("inCoffin", false)) else "取出灵棺", "/api/v1/me/beasts/coffin", {"beastId": beast_id})
	_button("注灵", "/api/v1/me/beasts/feed", {"beastId": beast_id, "count": 10})
	var cost: Dictionary = row.get("starCost", {}) if typeof(row.get("starCost", null)) == TYPE_DICTIONARY else {}
	if not cost.is_empty():
		_button("塑魂（碎片 %d/%d，阴气 %d）" % [int(row.get("fragments", 0)), int(cost.get("fragments", 0)), int(cost.get("yin", 0))], "/api/v1/me/beasts/star", {"beastId": beast_id})
	else:
		_box.add_child(UiKit.label("已满星，塑魂不能退", 26, UiTokens.TEXT_MUTED))
	if _text(row.get("weaponItemId", "")) != "":
		_button("卸下武器", "/api/v1/me/beasts/equip", {"beastId": beast_id, "slot": "weapon"})
	if _text(row.get("clothesItemId", "")) != "":
		_button("卸下衣服", "/api/v1/me/beasts/equip", {"beastId": beast_id, "slot": "clothes"})
	var gear: Array = data.get("gear", []) if typeof(data.get("gear", null)) == TYPE_ARRAY else []
	for piece in gear:
		if typeof(piece) != TYPE_DICTIONARY:
			continue
		var gear_row: Dictionary = piece
		var gear_slot := str(gear_row.get("slot", ""))
		if gear_slot != "weapon" and gear_slot != "clothes":
			continue
		var gear_id := str(gear_row.get("id", ""))
		var gear_name := str(gear_row.get("name", "装备"))
		_button("穿上%s" % gear_name, "/api/v1/me/beasts/equip", {"beastId": beast_id, "slot": gear_slot, "itemId": gear_id})
	if bool(row.get("extraOpen", false)):
		if _text(row.get("extraSkill", "")) != "":
			_button("卸下附加功法", "/api/v1/me/beasts/skill", {"beastId": beast_id, "skillSlug": ""})
		var skills: Array = data.get("skills", []) if typeof(data.get("skills", null)) == TYPE_ARRAY else []
		for skill in skills:
			if typeof(skill) != TYPE_DICTIONARY:
				continue
			var skill_row: Dictionary = skill
			var skill_slug := str(skill_row.get("slug", ""))
			_button("带上%s" % str(skill_row.get("name", skill_slug)), "/api/v1/me/beasts/skill", {"beastId": beast_id, "skillSlug": skill_slug})


func _unowned(data: Dictionary, owned: Array) -> void:
	var have := {}
	for item in owned:
		if typeof(item) == TYPE_DICTIONARY:
			have[str((item as Dictionary).get("slug", ""))] = true
	var catalog: Array = data.get("catalog", []) if typeof(data.get("catalog", null)) == TYPE_ARRAY else []
	var missing := ""
	for item in catalog:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		if have.has(str(row.get("slug", ""))):
			continue
		missing += "%s（%s） " % [str(row.get("name", "")), str(row.get("qualityName", ""))]
	if missing.is_empty():
		return
	var line := UiKit.wrap_label("还没遇到：%s" % missing, 26, UiTokens.TEXT_MUTED)
	line.custom_minimum_size = Vector2(900, 0)
	_box.add_child(line)


## JSON 空值转成字符串会变成 "<null>"，空装备会被当成已经穿上。
func _text(value: Variant) -> String:
	if typeof(value) != TYPE_STRING:
		return ""
	return value


func _button(text: String, path: String, body: Dictionary) -> void:
	var button := QKit.button(text, "o", 72, 26)
	button.pressed.connect(func() -> void: act_requested.emit(path, body))
	_box.add_child(button)


func _close() -> void:
	visible = false
	closed.emit()
