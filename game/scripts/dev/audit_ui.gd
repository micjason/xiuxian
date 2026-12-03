extends SceneTree
## 开发用：连本地服务器把每个页面截下来，并标出文字超出控件、控件跑出屏幕。
## godot --path game --script res://scripts/dev/audit_ui.gd -- /tmp/xiuxian-ui-audit

var _out := "/tmp/xiuxian-ui-audit"
var _hide_guide := false
var _scene: Node


func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() > 0:
		_out = args[0]
	DirAccess.make_dir_recursive_absolute(_out)
	_scene = load("res://scenes/main.tscn").instantiate()
	root.add_child(_scene)
	for i in 40:
		await process_frame
	await _wait_state()
	_dismiss()
	if str(_scene.get("_page")) == "battle":
		_scene.call("_leave_timeline_battle")
		await _wait(1.2)
	var state: Dictionary = _scene.get("_state")
	print("AUDIT state realm=%s power=%s version=%s" % [state.get("realmName"), state.get("power"), state.get("contentVersion")])
	await _page("cultivate", "01_cultivate")
	await _page("adventure", "02_adventure")
	_hide_guide = true
	_scene.call("_on_idle_stage", "")
	await _wait(1.2)
	await _shot("03_adventure_idle")
	_scan("adventure_idle")
	await _page("bag", "04_bag")
	_scene.call("open_enhance_entry")
	await _wait(0.6)
	await _shot("05_enhance_entry")
	_scan("enhance")
	await _close_popups()
	_scene.call("open_salvage")
	await _wait(0.5)
	await _shot("06_salvage")
	_scan("salvage")
	var salvage: Node = _scene.get("_salvage")
	if salvage != null and salvage.has_method("close"):
		salvage.call("close")
	await _close_popups()
	await _page("skill", "07_skill")
	await _scroll_shot("07_skill")
	await _page("cave", "08_cave")
	await _scroll_shot("08_cave")
	_scene.call("_open_breakthrough")
	await _wait(0.7)
	await _shot("09_breakthrough")
	_scan("breakthrough")
	_scene.call("_close_breakthrough")
	await _wait(0.3)
	_scene.call("open_settings")
	await _wait(0.5)
	await _shot("10_settings")
	_scan("settings")
	_scene.call("_on_manual_update_check")
	await _wait(2.2)
	await _shot("11_update_check")
	_scan("update")
	var settings: Node = _scene.get("_settings")
	if settings != null and settings.has_method("close"):
		settings.call("close")
	_scene.call("_open_fog")
	await _wait(2.4)
	await _shot("12_fog")
	_scan("fog")
	var login: Node = _scene.get("_login")
	if login != null and login.has_method("show"):
		login.call("show")
		await _wait(0.4)
		await _shot("13_login")
		_scan("login")
		login.call("hide")
	print("AUDIT done")
	quit()


func _wait(seconds: float) -> void:
	await create_timer(seconds).timeout


func _wait_state() -> void:
	var guard := 0
	while (_scene.get("_state") as Dictionary).is_empty() and guard < 80:
		await _wait(0.1)
		guard += 1
	await _wait(0.6)


func _dismiss() -> void:
	for key in ["_offline_popup", "_popup", "_item_popup", "_success_popup"]:
		var node: Node = _scene.get(key)
		if node != null and node.has_method("close_popup") and bool(node.get("visible")):
			node.call("close_popup")


func _close_popups() -> void:
	_dismiss()
	await _wait(0.2)


func _page(page: String, shot_name: String) -> void:
	_scene.call("_show_page", page)
	await _wait(0.45)
	await _shot(shot_name)
	_scan(page)


func _shot(name: String) -> void:
	if _hide_guide:
		var guide := _scene.get_node_or_null("GuideOverlay")
		if guide != null:
			guide.visible = false
	var window := root.get_window()
	if window != null:
		window.grab_focus()
	for i in 4:
		await process_frame
	RenderingServer.force_draw()
	await RenderingServer.frame_post_draw
	print("AUDIT at ", name, " page=", _scene.get("_page"))
	var image := root.get_viewport().get_texture().get_image()
	if image == null:
		print("AUDIT shot_failed ", name)
		return
	image.save_png("%s/%s.png" % [_out, name])
	print("AUDIT shot ", name, " ", image.get_width(), "x", image.get_height())


func _scroll_shot(prefix: String) -> void:
	var scrolls: Array[ScrollContainer] = []
	_collect_scrolls(_scene, scrolls)
	var index := 0
	for sc in scrolls:
		if not sc.is_visible_in_tree():
			continue
		var bar := sc.get_v_scroll_bar()
		if bar == null or bar.max_value <= bar.page + 12:
			continue
		sc.scroll_vertical = int(bar.max_value)
		await _wait(0.3)
		await _shot("%s_bottom_%d" % [prefix, index])
		_scan("%s_bottom" % prefix)
		sc.scroll_vertical = 0
		index += 1


func _collect_scrolls(node: Node, into: Array[ScrollContainer]) -> void:
	if node is ScrollContainer:
		into.append(node)
	for child in node.get_children():
		_collect_scrolls(child, into)


func _scan(page_name: String) -> void:
	_scan_node(_scene, page_name)


func _scan_node(node: Node, page_name: String) -> void:
	if node is Control and (node as Control).is_visible_in_tree():
		var control := node as Control
		var text := _text_of(control)
		if text != "" and not _inside_scroll(control):
			var need := control.get_minimum_size()
			if control.size.x + 6 < need.x or control.size.y + 6 < need.y:
				print("AUDIT overflow page=%s node=%s text=%s size=%s need=%s" % [page_name, control.name, text.left(28), control.size, need])
		var view := control.get_viewport().get_visible_rect()
		var rect := control.get_global_rect()
		if text != "" and rect.size.x > 8 and (rect.position.x < -6 or rect.position.y < -6 or rect.end.x > view.size.x + 6 or rect.end.y > view.size.y + 6):
			print("AUDIT offscreen page=%s node=%s text=%s rect=%s" % [page_name, control.name, text.left(28), rect])
	for child in node.get_children():
		_scan_node(child, page_name)


func _text_of(control: Control) -> String:
	if control is Label:
		return (control as Label).text.strip_edges()
	if control is Button:
		return (control as Button).text.strip_edges()
	return ""


func _inside_scroll(control: Control) -> bool:
	var parent := control.get_parent()
	while parent != null:
		if parent is ScrollContainer:
			return true
		parent = parent.get_parent()
	return false
