class_name QuizPage
extends Control
## 午时论道。题目、计时、名次和发奖都由服务器决定，这里只显示和回传选择。

signal closed
signal start_requested
signal answer_requested(choice: int)
signal timeout_requested

const MARKS := ["甲", "乙", "丙", "丁"]

var _title: Label
var _timer: Label
var _body: Label
var _options: VBoxContainer
var _extra: VBoxContainer
var _start: Button
var _deadline_ms := 0
var _correct_so_far := 0
var _timeout_sent := false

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
	column.add_theme_constant_override("separation", 16)
	column.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.add_child(column)
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	column.add_child(scroll)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 16)
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(box)
	_title = UiKit.label("午时论道", 40, UiTokens.TEXT)
	box.add_child(_title)
	_timer = UiKit.label("", 28, UiTokens.TEXT_MUTED)
	box.add_child(_timer)
	_body = UiKit.wrap_label("", 30, UiTokens.TEXT)
	_body.custom_minimum_size = Vector2(900, 0)
	box.add_child(_body)
	_options = VBoxContainer.new()
	_options.add_theme_constant_override("separation", 12)
	_options.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_child(_options)
	_extra = VBoxContainer.new()
	_extra.add_theme_constant_override("separation", 14)
	_extra.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_child(_extra)
	_start = QKit.button("开始答题", "o", 88, 32)
	_start.pressed.connect(func() -> void: start_requested.emit())
	box.add_child(_start)
	var back := QKit.button("离开", "g", 72, 28)
	back.pressed.connect(_close)
	column.add_child(back)


## 弹层加进树时是藏着的，只设锚点不会跟着父节点变大，内容就挤在上半屏。
func _fill_screen() -> void:
	if not is_inside_tree():
		return
	MainTheme.fill_parent(self)


func show_status(data: Dictionary) -> void:
	_fill_screen()
	_timeout_sent = false
	_deadline_ms = 0
	_correct_so_far = int(data.get("correct", 0))
	for child in _options.get_children():
		child.queue_free()
	for child in _extra.get_children():
		child.queue_free()
	var phase := str(data.get("phase", "before"))
	var total := int(data.get("total", 10))
	var correct := int(data.get("correct", 0))
	var finished := bool(data.get("finished", false))
	var question: Dictionary = data.get("question", {}) if typeof(data.get("question", null)) == TYPE_DICTIONARY else {}
	_start.visible = phase == "open" and question.is_empty() and not finished
	if finished:
		_show_result(data, correct, total, phase)
		return
	if not question.is_empty():
		_title.text = "第 %d / %d 题" % [int(question.get("index", 0)) + 1, total]
		_body.text = str(question.get("prompt", ""))
		_deadline_ms = int(question.get("deadlineMs", 0))
		var options: Array = question.get("options", [])
		for index in options.size():
			var choice := int(index)
			var mark := str(choice + 1)
			if choice < MARKS.size():
				mark = MARKS[choice]
			var button := QKit.button("%s  %s" % [mark, str(options[index])], "o", 88, 28)
			button.pressed.connect(func() -> void:
				for node in _options.get_children():
					if node is BaseButton:
						(node as BaseButton).disabled = true
				answer_requested.emit(choice))
			_options.add_child(button)
		_refresh_timer()
		return
	_title.text = "午时论道"
	_timer.text = ""
	if phase == "open":
		_body.text = _rules_text(data)
	elif phase == "after":
		_body.text = "今天已经散场。\n" + _rules_text(data)
	else:
		_body.text = "还没到中午 12:00。\n" + _rules_text(data)
	_show_yesterday(data)
	if phase != "open":
		_show_board(data, phase)


func _show_result(data: Dictionary, correct: int, total: int, phase: String) -> void:
	var reward: Dictionary = data.get("reward", {}) if typeof(data.get("reward", null)) == TYPE_DICTIONARY else {}
	var lines := "答对 %d / %d\n当场灵石 +%d" % [correct, total, int(reward.get("stones", 0))]
	var streak := int(reward.get("streak", 0))
	if streak > 1:
		lines += "\n连续答完 %d 天" % streak
	if int(reward.get("streakStones", 0)) > 0:
		lines += "\n连续奖励 灵石 +%d" % int(reward.get("streakStones", 0))
	if int(reward.get("minutes", 0)) > 0:
		lines += "\n另得当前境界 %d 分钟修为" % int(reward.get("minutes", 0))
	var rank = reward.get("rank", null)
	if typeof(rank) == TYPE_FLOAT or typeof(rank) == TYPE_INT:
		var place := int(rank)
		var bonus := int(reward.get("rankStones", 0))
		if bonus > 0:
			lines += "\n第 %d 名，名次灵石 +%d 已送进传书" % [place, bonus]
		else:
			lines += "\n第 %d 名。名次灵石发到前 10 名" % place
	elif correct <= 0:
		lines += "\n答对 0 题，不进今天的榜"
	elif phase == "after":
		lines += "\n名次正在揭晓"
	else:
		lines += "\n名次在 12:30 散场后揭晓，奖励进传书"
	_title.text = "今日结果"
	_timer.text = ""
	_body.text = lines
	_show_review(data)
	_show_board(data, phase)


func _show_yesterday(data: Dictionary) -> void:
	var yesterday: Dictionary = data.get("yesterday", {}) if typeof(data.get("yesterday", null)) == TYPE_DICTIONARY else {}
	if yesterday.is_empty():
		return
	var rank = yesterday.get("rank", null)
	var place := ""
	if typeof(rank) == TYPE_FLOAT or typeof(rank) == TYPE_INT:
		place = "，第 %d 名" % int(rank)
	_extra.add_child(UiKit.wrap_label("昨天答对 %d / %d%s" % [int(yesterday.get("correct", 0)), int(yesterday.get("total", 10)), place], 28, UiTokens.TEXT_MUTED))


func _show_review(data: Dictionary) -> void:
	var review: Array = data.get("review", []) if typeof(data.get("review", null)) == TYPE_ARRAY else []
	if review.is_empty():
		return
	_extra.add_child(UiKit.label("回看", 32, UiTokens.TEXT))
	for item in review:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		var mark := "答错"
		if bool(row.get("right", false)):
			mark = "答对"
		var text := "%s  %s\n你的选择：%s\n答案：%s" % [mark, str(row.get("prompt", "")), str(row.get("choice", "未作答")), str(row.get("answer", ""))]
		var explain := str(row.get("explain", ""))
		if not explain.is_empty():
			text += "\n" + explain
		var line := UiKit.wrap_label(text, 26, UiTokens.TEXT)
		line.custom_minimum_size = Vector2(900, 0)
		_extra.add_child(line)


func _show_board(data: Dictionary, phase: String) -> void:
	var board: Array = data.get("board", []) if typeof(data.get("board", null)) == TYPE_ARRAY else []
	if board.is_empty():
		return
	var heading := "目前排名"
	if phase == "after":
		heading = "今日榜"
	_extra.add_child(UiKit.label(heading, 32, UiTokens.TEXT))
	if phase != "after":
		var note := UiKit.wrap_label("12:30 散场后才定榜，名次灵石进传书。", 26, UiTokens.TEXT_MUTED)
		note.custom_minimum_size = Vector2(900, 0)
		_extra.add_child(note)
	for item in board:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var row: Dictionary = item
		var mine := ""
		if bool(row.get("self", false)):
			mine = "（你）"
		var line := UiKit.wrap_label("%d. %s%s  答对 %d  用时 %d 秒" % [int(row.get("rank", 0)), str(row.get("name", "")), mine, int(row.get("correct", 0)), int(row.get("seconds", 0))], 26, UiTokens.TEXT)
		line.custom_minimum_size = Vector2(900, 0)
		_extra.add_child(line)


func _rules_text(data: Dictionary) -> String:
	var rules: Dictionary = data.get("rules", {}) if typeof(data.get("rules", null)) == TYPE_DICTIONARY else {}
	var text := "每天 12:00 到 12:30。共 %d 题，每题 %d 秒。\n答对 1 题 %d 灵石，答错、超时、没答都不算。\n" % [int(data.get("total", 10)), int(data.get("seconds", 20)), int(rules.get("stonesEach", 30))]
	var minutes: Array = rules.get("minutes", []) if typeof(rules.get("minutes", null)) == TYPE_ARRAY else []
	for tier in minutes:
		if typeof(tier) != TYPE_DICTIONARY:
			continue
		text += "答对 %d 题，另给当前境界 %d 分钟修为。\n" % [int(tier.get("correct", 0)), int(tier.get("minutes", 0))]
	text += "名次先看答对题数，再看谁用时更短。答对 0 题不进榜。\n"
	var rank: Array = rules.get("rank", []) if typeof(rules.get("rank", null)) == TYPE_ARRAY else []
	var previous := 0
	for tier in rank:
		if typeof(tier) != TYPE_DICTIONARY:
			continue
		var through := int(tier.get("through", 0))
		var stones := int(tier.get("stones", 0))
		if through <= previous:
			continue
		if through == previous + 1:
			text += "第 %d 名 %d 灵石。\n" % [through, stones]
		else:
			text += "第 %d 到第 %d 名 %d 灵石。\n" % [previous + 1, through, stones]
		previous = through
	var streak: Array = rules.get("streak", []) if typeof(rules.get("streak", null)) == TYPE_ARRAY else []
	var days: Array[String] = []
	for tier in streak:
		if typeof(tier) == TYPE_DICTIONARY:
			days.append("第 %d 天 +%d" % [int(tier.get("days", 0)), int(tier.get("stones", 0))])
	if not days.is_empty():
		text += "连续答完的%s。\n" % "、".join(days)
	text += "名次灵石在散场后送进传书。这场不加攻击，也不改战力。"
	return text


func _process(_delta: float) -> void:
	if not visible or _deadline_ms <= 0:
		return
	_refresh_timer()


func _refresh_timer() -> void:
	var left := int(ceil((_deadline_ms / 1000.0) - Time.get_unix_time_from_system()))
	if left < 0:
		left = 0
	_timer.text = "剩余 %d 秒 · 已答对 %d" % [left, _correct_so_far]
	if left == 0 and not _timeout_sent:
		_timeout_sent = true
		timeout_requested.emit()


func _close() -> void:
	visible = false
	closed.emit()
