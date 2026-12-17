class_name TowerPage
extends Control
## 通天塔。挑战、扫荡、赐福和护持都由服务器决定。赐福不出这座塔。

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
	_box.add_child(UiKit.label("通天塔", 40, UiTokens.TEXT))
	if not bool(data.get("unlocked", false)):
		var locked := UiKit.wrap_label("到%s后才能进通天塔。从第一层往上打，打过的层每天可以扫。" % str(data.get("needRealm", "筑基")), 30, UiTokens.TEXT)
		locked.custom_minimum_size = Vector2(900, 0)
		_box.add_child(locked)
		return
	var rules: Dictionary = {}
	var raw_rules = data.get("rules", {})
	if typeof(raw_rules) == TYPE_DICTIONARY:
		rules = raw_rules
	var summary := "塔币 %d    已过 %d / %d 层    本周新过 %d 层\n每天免费扫 %d 次，扫的是 1 层到已过的层。赐福只在塔里生效。" % [_n(data.get("coins", 0)), _n(data.get("highest", 0)), _n(data.get("cap", 120)), _n(data.get("weekGain", 0)), _n(rules.get("sweepFree", 2), 2)]
	var head := UiKit.wrap_label(summary, 28, UiTokens.TEXT)
	head.custom_minimum_size = Vector2(900, 0)
	_box.add_child(head)
	var last_week := str(data.get("lastWeek", ""))
	if not last_week.is_empty():
		var week_line := UiKit.wrap_label(last_week, 26, UiTokens.TEXT_MUTED)
		week_line.custom_minimum_size = Vector2(900, 0)
		_box.add_child(week_line)
	_fight_block(data)
	_actions(data, rules)
	_blessings(data)
	_ribbon(data)
	_chapters(data)
	_board(data)


func _fight_block(data: Dictionary) -> void:
	var last = data.get("lastFight", null)
	if typeof(last) == TYPE_DICTIONARY:
		var fight: Dictionary = last
		var outcome := "没过"
		if bool(fight.get("win", false)):
			outcome = "过了"
		elif str(fight.get("reason", "")) == "timeout":
			outcome = "超时"
		elif str(fight.get("reason", "")) == "defeated":
			outcome = "落败"
		var line := UiKit.wrap_label("上一战：%s %s，用时 %d 秒。你剩 %d 血，对方剩 %d。" % [outcome, str(fight.get("name", "")), _n(fight.get("seconds", 0)), _n(fight.get("playerHp", 0)), _n(fight.get("bossHp", 0))], 26, UiTokens.TEXT)
		line.custom_minimum_size = Vector2(900, 0)
		_box.add_child(line)
	var pending: Array = []
	var raw_pending = data.get("pending", [])
	if typeof(raw_pending) == TYPE_ARRAY:
		pending = raw_pending
	if _n(data.get("pendingFloor", 0)) > 0:
		_box.add_child(UiKit.label("第 %d 层的赐福，选一个" % _n(data.get("pendingFloor", 0)), 30, UiTokens.TEXT))
		for item in pending:
			if typeof(item) != TYPE_DICTIONARY:
				continue
			var option: Dictionary = item
			var option_id := str(option.get("id", ""))
			var label := "%s：%s" % [str(option.get("name", "")), str(option.get("text", ""))]
			_button(label, "/api/v1/me/tower/blessing", {"optionId": option_id})
		return
	var nxt = data.get("next", null)
	if typeof(nxt) != TYPE_DICTIONARY:
		_box.add_child(UiKit.label("这座塔已经到顶", 30, UiTokens.TEXT))
		return
	var floor: Dictionary = nxt
	var text := "下一层 %d  %s\n%s\n攻 %d  防 %d  血 %d" % [_n(floor.get("floor", 0)), str(floor.get("name", "")), str(floor.get("blurb", "")), _n(floor.get("attack", 0)), _n(floor.get("defense", 0)), _n(floor.get("hp", 0))]
	var info := UiKit.wrap_label(text, 26, UiTokens.TEXT)
	info.custom_minimum_size = Vector2(900, 0)
	_box.add_child(info)
	var challenge := "挑战"
	if bool(data.get("guardReady", false)):
		challenge = "挑战（带着护持）"
	_button(challenge, "/api/v1/me/tower/fight", {})


func _actions(data: Dictionary, rules: Dictionary) -> void:
	if _n(data.get("highest", 0)) > 0:
		if _n(data.get("sweepLeft", 0)) > 0:
			_button("扫荡（剩 %d 次，可得 %d 塔币）" % [_n(data.get("sweepLeft", 0)), _n(data.get("sweepGain", 0))], "/api/v1/me/tower/sweep", {})
		else:
			_box.add_child(UiKit.label("今天的扫荡次数用完了", 26, UiTokens.TEXT_MUTED))
	var cost = data.get("buyCost", null)
	if cost != null and _n(data.get("buyLeft", 0)) > 0:
		_button("买一次扫荡（%d 塔币，还能买 %d）" % [_n(cost), _n(data.get("buyLeft", 0))], "/api/v1/me/tower/buy-sweep", {})
	if _n(data.get("pendingFloor", 0)) == 0 and data.get("next", null) != null:
		if bool(data.get("guardReady", false)):
			_box.add_child(UiKit.label("护持已经备好，下一战用掉", 26, UiTokens.TEXT))
		else:
			var guard_cost := _n(rules.get("guardCost", 40), 40)
			_button("买护持（%d 塔币，下一战 +%d%%）" % [guard_cost, _n(rules.get("guardPercent", 20), 20)], "/api/v1/me/tower/guard", {})


func _blessings(data: Dictionary) -> void:
	var blessings: Dictionary = {}
	var raw = data.get("blessings", {})
	if typeof(raw) == TYPE_DICTIONARY:
		blessings = raw
	var line := UiKit.wrap_label("破关意 %d/%d    守关意 %d/%d    续命意 %d/%d" % [_n(blessings.get("attack", 0)), _n(blessings.get("cap", 6), 6), _n(blessings.get("defense", 0)), _n(blessings.get("cap", 6), 6), _n(blessings.get("hp", 0)), _n(blessings.get("cap", 6), 6)], 26, UiTokens.TEXT_MUTED)
	line.custom_minimum_size = Vector2(900, 0)
	_box.add_child(line)


func _ribbon(data: Dictionary) -> void:
	var ribbon: Array = []
	var raw = data.get("ribbon", [])
	if typeof(raw) == TYPE_ARRAY:
		ribbon = raw
	if ribbon.is_empty():
		return
	var text := ""
	for item in ribbon:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		var mark := "·"
		var state := str(row.get("state", ""))
		if state == "cleared":
			mark = "过"
		elif state == "next":
			mark = "下"
		text += "%s%d " % [mark, _n(row.get("floor", 0))]
	var line := UiKit.wrap_label(text, 26, UiTokens.TEXT)
	line.custom_minimum_size = Vector2(900, 0)
	_box.add_child(line)


func _chapters(data: Dictionary) -> void:
	var chapters: Array = []
	var raw = data.get("chapters", [])
	if typeof(raw) == TYPE_ARRAY:
		chapters = raw
	var text := ""
	for item in chapters:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		text += "%s %d/%d  " % [str(row.get("name", "")), _n(row.get("cleared", 0)), 10]
	if text.is_empty():
		return
	var line := UiKit.wrap_label(text, 24, UiTokens.TEXT_MUTED)
	line.custom_minimum_size = Vector2(900, 0)
	_box.add_child(line)


func _board(data: Dictionary) -> void:
	var board: Array = []
	var raw = data.get("board", [])
	if typeof(raw) == TYPE_ARRAY:
		board = raw
	_box.add_child(UiKit.label("层数榜", 30, UiTokens.TEXT))
	if board.is_empty():
		_box.add_child(UiKit.label("还没有人过层", 26, UiTokens.TEXT_MUTED))
	for item in board:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		_box.add_child(UiKit.label("%d  %s  %d 层" % [_n(row.get("rank", 0)), str(row.get("name", "")), _n(row.get("floor", 0))], 26, UiTokens.TEXT))
	var self_row = data.get("self", null)
	if typeof(self_row) == TYPE_DICTIONARY:
		var mine: Dictionary = self_row
		_box.add_child(UiKit.label("我的名次 %d，%d 层" % [_n(mine.get("rank", 0)), _n(mine.get("floor", 0))], 26, UiTokens.TEXT))


## JSON 里的空值不是数字。直接 int(null) 会中断这一页，挑战和扫荡按钮就出不来。
func _n(value: Variant, fallback: int = 0) -> int:
	if typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT:
		return int(value)
	return fallback


func _button(text: String, path: String, body: Dictionary) -> void:
	var button := QKit.button(text, "o", 72, 26)
	button.pressed.connect(func() -> void: act_requested.emit(path, body))
	_box.add_child(button)


func _close() -> void:
	visible = false
	closed.emit()
