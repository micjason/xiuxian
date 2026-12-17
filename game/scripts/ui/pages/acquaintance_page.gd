class_name AcquaintancePage
extends Control
## 逢识。路上的问答、闻舟的每天四件事、办完再回来领，都由服务器记账。这里只显示和回传。

signal closed
signal act_requested(kind: String, extra: Dictionary)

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
	if _box == null:
		return
	for child in _box.get_children():
		child.queue_free()
	_box.add_child(UiKit.label(_text(data.get("title", ""), "逢识"), 40, UiTokens.TEXT))
	var notice := _text(data.get("notice", ""))
	if not notice.is_empty():
		_line(notice)
	var person := _dict(data.get("person", {}))
	var met := _flag(person.get("met", false))
	if met:
		_person_block(data, person)
		_errand_block(data)
		_visitor_block(data)
	else:
		_visitor_block(data)
		_person_block(data, person)
		_errand_block(data)


func _person_block(data: Dictionary, person: Dictionary) -> void:
	_heading("%s · %s" % [_text(person.get("name", ""), "闻舟"), _text(person.get("title", ""))])
	_line(_text(person.get("line", "")))
	var actions := _list(data.get("actions", []))
	for action_value in actions:
		var action := _dict(action_value)
		var detail := _text(action.get("detail", ""))
		if not detail.is_empty():
			_line(detail, true)
		_act(_text(action.get("label", "")), _text(action.get("id", "")), {}, _flag(action.get("enabled", false)))
		var reason := _text(action.get("reason", ""))
		if not reason.is_empty():
			_line(reason, true)
	var visit := _dict(data.get("visit", {}))
	_line(_text(visit.get("line", "")), true)
	_act(_text(visit.get("label", ""), "他来了"), "visit", {}, _flag(visit.get("ready", false)))
	var company := _dict(data.get("company", {}))
	_line(_text(company.get("line", "")), true)
	_act(_text(company.get("label", ""), "伴修"), "company", {}, _flag(company.get("ready", false)))


func _errand_block(data: Dictionary) -> void:
	_heading("嘱托")
	for errand_value in _list(data.get("errands", [])):
		var errand := _dict(errand_value)
		_line("%s · %s" % [_text(errand.get("title", "")), _text(errand.get("stateLabel", ""))])
		_line(_text(errand.get("detail", "")), true)
		var reward := _text(errand.get("rewardText", ""))
		if not reward.is_empty():
			_line(reward, true)
		if _text(errand.get("state", "")) == "ready":
			_act(_text(errand.get("claimLabel", ""), "回去领"), "claim", {"errandId": _text(errand.get("id", ""))}, true)


func _visitor_block(data: Dictionary) -> void:
	_heading("驻足")
	for visitor_value in _list(data.get("visitors", [])):
		var visitor := _dict(visitor_value)
		_line("%s · %s" % [_text(visitor.get("place", "")), _text(visitor.get("name", ""))])
		_line(_text(visitor.get("prompt", "")))
		if _flag(visitor.get("chosen", false)):
			_line(_text(visitor.get("line", "")), true)
		else:
			var visitor_id := _text(visitor.get("id", ""))
			for option_value in _list(visitor.get("options", [])):
				var option := _dict(option_value)
				_act(_text(option.get("label", "")), "choose", {"visitorId": visitor_id, "optionId": _text(option.get("id", ""))}, true)
		var reply: Variant = visitor.get("reply", null)
		if typeof(reply) == TYPE_DICTIONARY:
			var reply_dict: Dictionary = reply
			_act(_text(reply_dict.get("label", ""), "回话"), "claim", {"errandId": _text(reply_dict.get("errandId", ""))}, true)


func _heading(text: String) -> void:
	_box.add_child(UiKit.label(text, 32, UiTokens.TEXT))


func _line(text: String, muted: bool = false) -> void:
	if text.is_empty():
		return
	var color: Color = UiTokens.TEXT_MUTED if muted else UiTokens.TEXT
	var label := UiKit.wrap_label(text, 28, color)
	label.custom_minimum_size = Vector2(900, 0)
	_box.add_child(label)


func _act(label: String, kind: String, extra: Dictionary, enabled: bool) -> void:
	if label.is_empty() or kind.is_empty():
		return
	var kind_color: String = "o" if enabled else "g"
	var button := QKit.button(label, kind_color, 72, 28)
	button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	button.disabled = not enabled
	var payload := extra.duplicate()
	button.pressed.connect(func() -> void:
		act_requested.emit(kind, payload))
	_box.add_child(button)


func _dict(value: Variant) -> Dictionary:
	if typeof(value) == TYPE_DICTIONARY:
		return value
	return {}


func _list(value: Variant) -> Array:
	if typeof(value) == TYPE_ARRAY:
		return value
	return []


func _text(value: Variant, fallback: String = "") -> String:
	if typeof(value) != TYPE_STRING:
		return fallback
	return value


func _flag(value: Variant) -> bool:
	if typeof(value) != TYPE_BOOL:
		return false
	return value


func _close() -> void:
	visible = false
	closed.emit()
