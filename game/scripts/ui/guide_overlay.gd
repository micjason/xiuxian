class_name GuideOverlay
extends Control
## 首局弱引导：不挡住整屏，只在相关按钮旁边放一张可跳过的卡片。

signal requested(op: String, step: String)

var _card: Panel
var _title: Label
var _body: Label
var _arrow: Label
var _step := ""
var _target := ""


func _init() -> void:
	name = "GuideOverlay"
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	visible = false
	_card = Panel.new()
	_card.name = "GuideCard"
	_card.mouse_filter = Control.MOUSE_FILTER_STOP
	var box := StyleBoxFlat.new()
	box.bg_color = Color("f7f1e8")
	box.border_color = Color("8a5a3a")
	box.set_border_width_all(3)
	box.set_corner_radius_all(22)
	_card.add_theme_stylebox_override("panel", box)
	_card.size = Vector2(820, 300)
	add_child(_card)
	_title = Label.new()
	_title.name = "GuideTitle"
	_title.position = Vector2(28, 22)
	_title.size = Vector2(760, 48)
	_title.add_theme_font_size_override("font_size", 36)
	_title.add_theme_color_override("font_color", Color("3d2a22"))
	_card.add_child(_title)
	_body = Label.new()
	_body.name = "GuideBody"
	_body.position = Vector2(28, 78)
	_body.size = Vector2(760, 108)
	_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_body.add_theme_font_size_override("font_size", 28)
	_body.add_theme_color_override("font_color", Color("5c463c"))
	_card.add_child(_body)
	var ok := QKit.button("知道了", "m", 84, 32)
	ok.name = "GuideNext"
	ok.position = Vector2(430, 198)
	ok.size = Vector2(180, 84)
	ok.pressed.connect(func() -> void:
		if _step != "":
			requested.emit("complete", _step))
	_card.add_child(ok)
	var skip := QKit.button("跳过", "o", 84, 32)
	skip.name = "GuideSkip"
	skip.position = Vector2(630, 198)
	skip.size = Vector2(160, 84)
	skip.pressed.connect(func() -> void: requested.emit("skip", _step))
	_card.add_child(skip)
	_arrow = Label.new()
	_arrow.name = "GuideArrow"
	_arrow.text = "▼"
	_arrow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_arrow.add_theme_font_size_override("font_size", 42)
	_arrow.add_theme_color_override("font_color", Color("c9875a"))
	add_child(_arrow)


func step() -> String:
	return _step


func target() -> String:
	return _target


func sync(state: Dictionary, blocked: bool) -> void:
	var guide: Variant = state.get("guide", {})
	if typeof(guide) != TYPE_DICTIONARY or str((guide as Dictionary).get("status", "")) != "active":
		visible = false
		_step = ""
		_target = ""
		return
	_step = str((guide as Dictionary).get("step", ""))
	var shown := NewbieGuide.copy(_step)
	if shown.is_empty():
		visible = false
		_target = ""
		return
	_target = str(shown.get("target", ""))
	if blocked:
		visible = false
		return
	visible = true
	_title.text = str(shown.get("title", ""))
	var body := str(shown.get("body", ""))
	if _step == "breakthrough":
		var extra := NewbieGuide.breakthrough_extra(state)
		if not extra.is_empty():
			body = "%s%s" % [body, extra]
	_body.text = body
	_place()


func point_at(point: Vector2) -> void:
	if not visible or point == Vector2.ZERO:
		_arrow.visible = false
		return
	_arrow.visible = true
	_arrow.position = point - global_position - Vector2(18, 24)
	if _card.get_global_rect().grow(8).has_point(point):
		_arrow.visible = false


func _place() -> void:
	var view := get_viewport_rect().size if is_inside_tree() else Vector2(1080, 2340)
	# 历练的卡片放在场景上，留出下面的关卡和「挑战」。其他步骤避开底栏和大圆钮。
	var y := 480.0
	if _target == "cultivation":
		y = 360.0
	elif _target != "adventure":
		y = maxf(240.0, view.y - 820.0 - _card.size.y)
	var x := clampf((view.x - _card.size.x) * 0.5, 24.0, maxf(24.0, view.x - _card.size.x - 24.0))
	_card.position = Vector2(x, y)


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED and visible:
		_place()
