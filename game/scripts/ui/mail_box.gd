extends Control
## 飞剑传书：列表、打开、领取、删除、一键领取、一键删除。
## 一键删除只清已读、已领和过期的信，未领取的奖励留着。

signal player_state(state: Dictionary)
signal mail_counts(mail: Dictionary)
signal toast_line(text: String)

const TABS: Array[Dictionary] = [
	{"id": "all", "name": "全部"},
	{"id": "unclaimed", "name": "未领"},
	{"id": "system", "name": "系统"},
	{"id": "reward", "name": "奖励"},
	{"id": "compensation", "name": "补偿"},
	{"id": "activity", "name": "活动"},
]

var _letters: Array = []
var _tab := "all"
var _live := false
var _busy := false
var _detail_id := ""
var _list: VBoxContainer
var _detail: VBoxContainer
var _filters: HBoxContainer
var _hint: Label


func _init() -> void:
	visible = false
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	var dim := ColorRect.new()
	dim.color = UiTokens.SCRIM
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.gui_input.connect(_on_dim)
	add_child(dim)
	var panel := PanelContainer.new()
	panel.anchor_left = 0.0
	panel.anchor_right = 1.0
	panel.anchor_top = 1.0
	panel.anchor_bottom = 1.0
	panel.offset_top = -1280
	panel.offset_bottom = 0
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	var box := StyleBoxFlat.new()
	box.bg_color = UiTokens.SURFACE_SOLID
	box.border_color = UiTokens.Q_COCOA
	box.set_border_width_all(4)
	box.corner_radius_top_left = 28
	box.corner_radius_top_right = 28
	panel.add_theme_stylebox_override("panel", box)
	add_child(panel)
	var column := UiKit.vbox(UiTokens.SP_2)
	panel.add_child(column)
	var head := UiKit.hbox(UiTokens.SP_2)
	column.add_child(head)
	var title := UiKit.label("飞剑传书", UiTokens.FS_H1, UiTokens.GOLD)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(title)
	var close := UiKit.button("关闭", MainTheme.VAR_SECONDARY, UiTokens.H_TOUCH)
	close.size_flags_horizontal = Control.SIZE_SHRINK_END
	close.custom_minimum_size = Vector2(160, UiTokens.H_TOUCH)
	close.pressed.connect(hide_box)
	head.add_child(close)
	_filters = UiKit.hbox(8)
	column.add_child(_filters)
	for tab in TABS:
		var button := UiKit.button(str(tab.get("name", "")), MainTheme.VAR_SECONDARY, 72)
		button.pressed.connect(_on_tab.bind(str(tab.get("id", "all"))))
		_filters.add_child(button)
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.custom_minimum_size = Vector2(0, 720)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	column.add_child(scroll)
	var host := UiKit.vbox(UiTokens.SP_2)
	host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(host)
	_list = UiKit.vbox(UiTokens.SP_2)
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	host.add_child(_list)
	_detail = UiKit.vbox(UiTokens.SP_2)
	_detail.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_detail.visible = false
	host.add_child(_detail)
	_hint = UiKit.wrap_label("一键删除只清已读、已领和过期的传书，没领的奖励会留下。", UiTokens.FS_CAPTION, UiTokens.TEXT_MUTED)
	column.add_child(_hint)
	var actions := UiKit.hbox(UiTokens.TAP_GAP)
	column.add_child(actions)
	var claim_all := UiKit.button("一键领取", MainTheme.VAR_PRIMARY)
	claim_all.pressed.connect(_claim_all)
	actions.add_child(claim_all)
	var delete_read := UiKit.button("一键删除", MainTheme.VAR_SECONDARY)
	delete_read.pressed.connect(_delete_read)
	actions.add_child(delete_read)


func open_demo() -> void:
	_live = false
	_letters = [{
		"id": "demo",
		"category": "reward",
		"categoryName": "奖励",
		"title": "传书示例",
		"body": "演示模式不连服务器。正式游戏里，补偿和福利会送到这里，点领取才进背包。",
		"sender": "飞剑传书",
		"createdAt": "",
		"expireAt": "",
		"read": false,
		"claimed": false,
		"expired": false,
		"hasAttachments": true,
		"attachments": [{"kind": "spirit_stone", "name": "灵石", "quantity": 100}],
	}]
	_tab = "all"
	_show_list()
	visible = true


func open_live() -> void:
	_live = true
	_tab = "all"
	visible = true
	await _reload()


func hide_box() -> void:
	visible = false
	_detail_id = ""


static func filtered(letters: Array, tab: String) -> Array:
	var out: Array = []
	for raw in letters:
		if typeof(raw) != TYPE_DICTIONARY:
			continue
		var letter: Dictionary = raw
		if tab == "unclaimed":
			if bool(letter.get("hasAttachments", false)) and not bool(letter.get("claimed", false)) and not bool(letter.get("expired", false)):
				out.append(letter)
		elif tab == "all" or tab.is_empty():
			out.append(letter)
		elif str(letter.get("category", "")) == tab:
			out.append(letter)
	return out


static func expire_label(iso: String, expired: bool) -> String:
	if expired:
		return "已过期"
	if iso.is_empty():
		return ""
	var unix := Time.get_unix_time_from_datetime_string(iso)
	if unix <= 0:
		return ""
	var left := unix - Time.get_unix_time_from_system()
	if left <= 0:
		return "即将过期"
	var days := int(ceili(left / 86400.0))
	if days <= 1:
		return "今天过期"
	return "剩余 %d 天" % days


func _on_dim(event: InputEvent) -> void:
	if event is InputEventMouseButton and (event as InputEventMouseButton).pressed:
		hide_box()
	elif event is InputEventScreenTouch and (event as InputEventScreenTouch).pressed:
		hide_box()


func _on_tab(tab: String) -> void:
	_tab = tab
	_detail_id = ""
	_show_list()


func _show_list() -> void:
	_detail.visible = false
	_list.visible = true
	_filters.visible = true
	UiKit.clear(_list)
	var shown := filtered(_letters, _tab)
	if shown.is_empty():
		_list.add_child(UiKit.wrap_label("这里还没有传书。", UiTokens.FS_BODY, UiTokens.TEXT_MUTED))
		return
	for raw in shown:
		var letter: Dictionary = raw
		var button := Button.new()
		button.alignment = HORIZONTAL_ALIGNMENT_LEFT
		button.custom_minimum_size = Vector2(0, 120)
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var mark := "未读"
		if bool(letter.get("hasAttachments", false)) and not bool(letter.get("claimed", false)) and not bool(letter.get("expired", false)):
			mark = "可领取"
		elif bool(letter.get("expired", false)):
			mark = "已过期"
		elif bool(letter.get("claimed", false)):
			mark = "已领取"
		elif bool(letter.get("read", false)):
			mark = "已读"
		button.text = "%s  %s\n%s · %s" % [str(letter.get("categoryName", "传书")), str(letter.get("title", "")), mark, expire_label(str(letter.get("expireAt", "")), bool(letter.get("expired", false)))]
		button.add_theme_font_size_override("font_size", UiTokens.FS_BODY)
		var id := str(letter.get("id", ""))
		button.pressed.connect(_open_letter.bind(id))
		_list.add_child(button)


func _letter(id: String) -> Dictionary:
	for raw in _letters:
		if typeof(raw) == TYPE_DICTIONARY and str((raw as Dictionary).get("id", "")) == id:
			return raw
	return {}


func _open_letter(id: String) -> void:
	if _busy:
		return
	_detail_id = id
	if _live:
		_busy = true
		var data: Dictionary = await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/mail/%s" % id.uri_encode(), {}, PlayerApi.token())
		_busy = false
		if not visible:
			return
		if int(data.get("code", 0)) != 200:
			toast_line.emit(PlayerApi.error_message(data))
			return
		var letter: Dictionary = data.get("letter", {})
		_replace(letter)
		_emit_mail(data.get("mail", {}))
	_show_detail(_letter(id))


func _show_detail(letter: Dictionary) -> void:
	if letter.is_empty():
		_show_list()
		return
	_list.visible = false
	_filters.visible = false
	_detail.visible = true
	UiKit.clear(_detail)
	_detail.add_child(UiKit.label("%s · %s" % [str(letter.get("categoryName", "")), str(letter.get("sender", "飞剑传书"))], UiTokens.FS_CAPTION, UiTokens.TEXT_MUTED))
	_detail.add_child(UiKit.label(str(letter.get("title", "")), UiTokens.FS_H2, UiTokens.TEXT))
	var due := expire_label(str(letter.get("expireAt", "")), bool(letter.get("expired", false)))
	if not due.is_empty():
		_detail.add_child(UiKit.label(due, UiTokens.FS_CAPTION, UiTokens.TEXT_MUTED if due == "已过期" else UiTokens.WARNING))
	_detail.add_child(UiKit.wrap_label(str(letter.get("body", "")), UiTokens.FS_BODY, UiTokens.TEXT))
	var attachments: Array = letter.get("attachments", [])
	if attachments.is_empty():
		_detail.add_child(UiKit.wrap_label("这封没有附件。", UiTokens.FS_BODY, UiTokens.TEXT_MUTED))
	else:
		for raw in attachments:
			if typeof(raw) != TYPE_DICTIONARY:
				continue
			var row: Dictionary = raw
			_detail.add_child(UiKit.label("%s ×%s" % [str(row.get("name", "")), str(row.get("quantity", 1))], UiTokens.FS_BODY, UiTokens.GOLD))
	var actions := UiKit.hbox(UiTokens.TAP_GAP)
	_detail.add_child(actions)
	var back := UiKit.button("返回", MainTheme.VAR_SECONDARY)
	back.pressed.connect(_show_list)
	actions.add_child(back)
	var claimable := bool(letter.get("hasAttachments", false)) and not bool(letter.get("claimed", false)) and not bool(letter.get("expired", false))
	if claimable:
		var claim := UiKit.button("领取物品", MainTheme.VAR_PRIMARY)
		claim.pressed.connect(_claim_one.bind(str(letter.get("id", ""))))
		actions.add_child(claim)
	var deletable := bool(letter.get("expired", false)) or bool(letter.get("claimed", false)) or (not bool(letter.get("hasAttachments", false)) and bool(letter.get("read", false)))
	if deletable:
		var delete_one := UiKit.button("删除", MainTheme.VAR_SECONDARY)
		delete_one.pressed.connect(_delete_one.bind(str(letter.get("id", ""))))
		actions.add_child(delete_one)


func _claim_one(id: String) -> void:
	if not _live:
		toast_line.emit("演示模式不会把附件放进背包")
		return
	if _busy:
		return
	_busy = true
	var data := await PlayerApi.post_action("/api/v1/me/mail/%s/claim" % id.uri_encode())
	_busy = false
	if not visible:
		return
	if int(data.get("code", 0)) != 200:
		toast_line.emit(PlayerApi.error_message(data))
		return
	_apply_box(data)
	if data.has("state"):
		player_state.emit(data.get("state", {}))
	toast_line.emit(str(data.get("summary", "已领取")))
	_show_detail(_letter(id))


func _claim_all() -> void:
	if not _live:
		toast_line.emit("演示模式不会把附件放进背包")
		return
	if _busy:
		return
	_busy = true
	var data := await PlayerApi.post_action("/api/v1/me/mail/claim-all")
	_busy = false
	if not visible:
		return
	if int(data.get("code", 0)) != 200:
		toast_line.emit(PlayerApi.error_message(data))
		return
	_apply_box(data)
	if data.has("state"):
		player_state.emit(data.get("state", {}))
	toast_line.emit(str(data.get("summary", "已领取")))
	_show_list()


func _delete_one(id: String) -> void:
	if not _live:
		_letters = _letters.filter(func(row): return typeof(row) != TYPE_DICTIONARY or str((row as Dictionary).get("id", "")) != id)
		_show_list()
		return
	if _busy:
		return
	_busy = true
	var data := await PlayerApi.post_action("/api/v1/me/mail/%s/delete" % id.uri_encode())
	_busy = false
	if not visible:
		return
	if int(data.get("code", 0)) != 200:
		toast_line.emit(PlayerApi.error_message(data))
		return
	_apply_box(data)
	_emit_mail(data.get("mail", {}))
	toast_line.emit("已删除")
	_show_list()


func _delete_read() -> void:
	if not _live:
		toast_line.emit("演示模式没有可删除的传书")
		return
	if _busy:
		return
	_busy = true
	var data := await PlayerApi.post_action("/api/v1/me/mail/delete-read")
	_busy = false
	if not visible:
		return
	if int(data.get("code", 0)) != 200:
		toast_line.emit(PlayerApi.error_message(data))
		return
	_apply_box(data)
	_emit_mail(data.get("mail", {}))
	toast_line.emit(str(data.get("summary", "已删除")))
	_show_list()


func _reload() -> void:
	if _busy:
		return
	_busy = true
	var data: Dictionary = await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/mail", {}, PlayerApi.token())
	_busy = false
	if not visible:
		return
	if int(data.get("code", 0)) != 200:
		toast_line.emit(PlayerApi.error_message(data))
		_letters = []
		_show_list()
		return
	_letters = data.get("letters", [])
	_emit_mail(data.get("mail", {}))
	if _detail_id.is_empty():
		_show_list()
	else:
		_show_detail(_letter(_detail_id))


func _apply_box(data: Dictionary) -> void:
	if data.has("letters"):
		_letters = data.get("letters", [])
	_emit_mail(data.get("mail", {}))


func _replace(letter: Dictionary) -> void:
	if letter.is_empty():
		return
	var id := str(letter.get("id", ""))
	for i in _letters.size():
		if typeof(_letters[i]) == TYPE_DICTIONARY and str((_letters[i] as Dictionary).get("id", "")) == id:
			_letters[i] = letter
			return
	_letters.append(letter)


func _emit_mail(mail: Variant) -> void:
	if typeof(mail) == TYPE_DICTIONARY:
		mail_counts.emit(mail)
