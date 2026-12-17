class_name CavePage
extends Control
## 洞府总览：傀儡、药园、炼丹、炼器、阵法、迷雾。强化走背包。
## 药园/炼丹/炼器本页下方点选种子或材料，不弹背包。
## 灰盒验证期：纯色底板，无精画背景/地标/水火特效。
## 数据来自 CaveView.build；写操作发 action_requested。服务器权威结算。

signal back_requested
signal fog_requested
signal beast_requested
signal enhance_entry_requested
signal action_requested(kind: String, payload: Dictionary)

const MODE_OVERVIEW := "overview"
const MODE_PUPPET := "puppet"
const MODE_GARDEN := "garden"
const MODE_ALCHEMY := "alchemy"
const MODE_FORGE := "forge"
const MODE_ENHANCE := "enhance"  # 保留代码路径但不从总览进入
const MODE_ARRAY := "array"
const MODE_SCRIPTURE := "scripture"

## 页面区相对画布原点：洞府页顶栏为紧凑态（无修为条），约 y=160；左 24 为 PAGE_MARGIN。
const ORIGIN := Vector2(24, 160)
const DESIGN := Vector2(1080, 2340)
## 洞府弹层安全区：勿挡全局顶栏下沿与底栏（热区表底栏顶 y=2124）。
const SAFE_TOP := 250.0
const SAFE_BOTTOM := 2124.0
const OVERLAY_DIM := Color(0.05, 0.03, 0.02, 0.62)

# L0 热区：六入口，都落在底栏上面。
const HS_PUPPET := Rect2(48, 516, 984, 148)
const HS_GARDEN := Rect2(48, 676, 984, 148)
const HS_ALCHEMY := Rect2(48, 836, 984, 148)
const HS_FORGE := Rect2(48, 996, 984, 148)
const HS_ARRAY := Rect2(48, 1156, 984, 148)
const HS_FOG := Rect2(48, 1316, 984, 148)
const HS_BEAST := Rect2(48, 1476, 984, 148)
const HS_ENHANCE := Rect2(48, 2200, 10, 10)  # 强化走背包，总览不放按钮
const HS_STONE := Rect2(40, 118, 300, 88)
const HS_WOOD := Rect2(370, 118, 300, 88)
const HS_SERVANT := Rect2(700, 118, 340, 88)
const HS_ALLOC := Rect2(36, 1836, 1008, 120)
const HS_HIRE := Rect2(700, 360, 340, 88)
const HS_MAT_BAR := [
	Rect2(48, 1680, 230, 160),
	Rect2(298, 1680, 230, 160),
	Rect2(548, 1680, 230, 160),
	Rect2(798, 1680, 230, 160),
]

# L1 共用 / 药园（v3：畦下移贴垄 / 种子抽屉顶 y=1580）
const HS_BACK := Rect2(30, 250, 96, 96)
const HS_UPGRADE := Rect2(700, 250, 200, 88)
const HS_CLAIM_ALL := Rect2(40, 360, 260, 72)
const HS_PLOTS := [
	Rect2(270, 960, 260, 240),
	Rect2(550, 960, 260, 240),
	Rect2(255, 1185, 270, 255),
	Rect2(550, 1185, 270, 255),
]
const HS_SEEDS := [
	Rect2(48, 1670, 320, 175),
	Rect2(388, 1670, 320, 175),
	Rect2(728, 1670, 320, 175),
]
# 炼丹（v3：托盘贴地 y≈1100；石台 SY=1400；炉火仍挂 HS_FURNACE）
const HS_FURNACE := Rect2(250, 400, 580, 580)
const HS_TRAYS := [Rect2(50, 1100, 300, 210), Rect2(730, 1115, 300, 210)]
const HS_RECIPE_ROWS := [
	Rect2(48, 1472, 984, 134),
	Rect2(48, 1620, 984, 134),
	Rect2(48, 1768, 984, 134),
]
const HS_RECIPE_CTAS := [
	Rect2(780, 1504, 220, 72),
	Rect2(780, 1652, 220, 72),
	Rect2(780, 1800, 220, 72),
]
# 强化（v3：阵心略上；符文石 y=1448；成功闪勿盖 y≥2124）
const HS_EQ_RING := [
	Rect2(70, 470, 116, 116), Rect2(250, 420, 116, 116), Rect2(470, 400, 116, 116),
	Rect2(690, 420, 116, 116), Rect2(870, 490, 116, 116), Rect2(900, 710, 116, 116),
]
const HS_ARRAY_HEART := Rect2(440, 760, 200, 200)
const HS_ENHANCE_BTN := Rect2(160, 1448, 320, 100)
const HS_ENHANCE_MAX := Rect2(580, 1448, 320, 100)

const FX_WATER := "res://anim_q/dongfu/garden_water/garden_water_fx.tscn"
const FX_FIRE := "res://anim_q/dongfu/alchemy_fire/alchemy_fire_fx.tscn"
const FX_ARRAY := "res://anim_q/dongfu/enhance_array/enhance_array_fx.tscn"

var _mode := MODE_OVERVIEW
var _view: Dictionary = {}
var _plant_slot := -1
var _bind_sig := 0
var _stage: Control
var _fx_host: Node2D
var _water_fx: Node2D
var _fire_fx: Node2D
var _array_fx: Node2D
var _title_label: Label
## 强化场所：已穿戴装备环 + 阵心选中（同行囊 BagModel / EquipModel，不另做强化系统）。
var _bag: BagModel
var _enhance_selected_id := ""
## 阵法日游：本地朝向与旋转次数（未提交前不打服务器）。
var _array_rots: Dictionary = {}
var _array_spin_count := 0
var _alchemy_slots: Array = []  # [{itemSlug,count}]
var _alchemy_recipe_y0 := 1630.0
var _alchemy_last_recipe := ""
var _forge_blueprint := ""
var _forge_picked: Array = []  # material slugs tapped into craft zone


func _init() -> void:
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mouse_filter = Control.MOUSE_FILTER_PASS
	_stage = Control.new()
	_stage.name = "CaveStage"
	_stage.set_anchors_preset(Control.PRESET_FULL_RECT)
	_stage.mouse_filter = Control.MOUSE_FILTER_PASS
	add_child(_stage)
	_fx_host = Node2D.new()
	_fx_host.name = "CaveFxHost"
	_stage.add_child(_fx_host)
	# 不在 _init 加载 3 个洞府 FX（Android 启动时 PlayScreen 构造即实例化 CavePage 易闪退）；
	# bind / _render / 播放路径再 _ensure_fx。空 _fx_host 保留。
	_render()


func sheet_anchor() -> Control:
	return null


func sheet_pad() -> float:
	return 0.0


func mode() -> String:
	return _mode


func view() -> Dictionary:
	return _view


func bind(state: Dictionary, content: Dictionary) -> void:
	_view = CaveView.build(state, content)
	_bag = BagModel.from_state(state, content)
	_ensure_enhance_selection()
	if _mode == MODE_ARRAY:
		var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
		if bool(ad.get("clearedToday", false)) or not bool(ad.get("enabled", false)) or typeof(ad.get("puzzle", null)) != TYPE_DICTIONARY:
			_mode = MODE_OVERVIEW
			_array_rots.clear()
			_array_spin_count = 0
	# 首次 bind / 入树后再加载 FX，与改前进入洞府后的表现一致
	_ensure_fx()
	var sig := _stable_sig()
	if sig == _bind_sig:
		_sync_alchemy_fire()
		_touch_live_labels()
		return
	_render()


func _stable_sig() -> int:
	# 灵石数字和「还剩几秒」每跳心跳都会变。这两样只改已有文字，不拆整页。
	var copy := _view.duplicate(true)
	copy.erase("spiritStones")
	_erase_lines(copy.get("plots", []))
	_erase_lines(copy.get("alchemy", []))
	var forge: Variant = copy.get("forge", null)
	if typeof(forge) == TYPE_DICTIONARY:
		_erase_lines((forge as Dictionary).get("jobs", []))
	return hash([copy, _mode, _plant_slot, _enhance_selected_id, _bag_sig(), _array_rots, _array_spin_count, _alchemy_slots, _forge_blueprint, _forge_picked])


func _erase_lines(rows: Variant) -> void:
	if typeof(rows) != TYPE_ARRAY:
		return
	for row in rows:
		if typeof(row) == TYPE_DICTIONARY:
			(row as Dictionary).erase("line")


func _touch_live_labels() -> void:
	_set_node_label("StonePill", OfflineView.grouped(float(_view.get("spiritStones", 0))))
	var plots: Array = _view.get("plots", []) if typeof(_view.get("plots", null)) == TYPE_ARRAY else []
	for i in plots.size():
		if typeof(plots[i]) != TYPE_DICTIONARY:
			continue
		var plot := plots[i] as Dictionary
		_set_node_label("PlotChip_%d" % int(plot.get("slot", i)), _plot_chip_text(plot))
	var jobs: Array = _view.get("alchemy", []) if typeof(_view.get("alchemy", null)) == TYPE_ARRAY else []
	var queue_len := int(_view.get("alchemyQueueLength", 2))
	for i in HS_TRAYS.size():
		var job: Dictionary = jobs[i] if i < jobs.size() and typeof(jobs[i]) == TYPE_DICTIONARY else {}
		_set_node_label("TrayChip_%d" % i, _tray_chip_text(job, i >= queue_len))
	var forge: Dictionary = _view.get("forge", {}) if typeof(_view.get("forge", null)) == TYPE_DICTIONARY else {}
	var forge_jobs: Array = forge.get("jobs", []) if typeof(forge.get("jobs", null)) == TYPE_ARRAY else []
	if not forge_jobs.is_empty() and typeof(forge_jobs[0]) == TYPE_DICTIONARY:
		var job := forge_jobs[0] as Dictionary
		_set_node_label("ForgeJob", str(job.get("line", job.get("status", ""))))


func _set_node_label(node_name: String, text: String) -> void:
	if _stage == null:
		return
	var node := _stage.find_child(node_name, true, false)
	if node == null:
		return
	var lab := _first_label(node)
	if lab != null:
		lab.text = text


func _first_label(node: Node) -> Label:
	if node is Label:
		return node as Label
	for child in node.get_children():
		var found := _first_label(child)
		if found != null:
			return found
	return null


func _plot_chip_text(plot: Dictionary) -> String:
	var status := str(plot.get("status", "empty"))
	var line := str(plot.get("line", ""))
	if status == "empty":
		return "选择下方种子" if _plant_slot == int(plot.get("slot", 0)) else "点击种植"
	if status == "ready":
		return "可收"
	return line if not line.is_empty() else "生长中"


func _tray_chip_text(job: Dictionary, locked: bool) -> String:
	if locked:
		return "未解锁"
	if job.is_empty():
		return "点选配方"
	if str(job.get("status", "")) == "ready":
		return "可领 · %s" % str(job.get("outputName", "丹药"))
	return "%s · %s" % [str(job.get("outputName", "丹药")), str(job.get("line", "炼制中"))]


## 强化阵当前选中的已穿戴装备 id（空 = 未选）；play_screen.open_enhance_entry 优先用它。
func selected_enhance_id() -> String:
	return _enhance_selected_id


func _bag_sig() -> int:
	if _bag == null:
		return 0
	var rows: Array = []
	for item in _bag.items:
		rows.append([item.get("id"), item.get("enhance"), item.get("equipped"), item.get("equipped_slot_id")])
	return hash([rows, _bag.enhance_exp, _bag.uses_essence])


func _ensure_enhance_selection() -> void:
	if _bag == null:
		_enhance_selected_id = ""
		return
	if not _enhance_selected_id.is_empty() and not _bag.find(_enhance_selected_id).is_empty():
		return
	_enhance_selected_id = EquipModel.worn_enhance_target(_bag)
	if not _enhance_selected_id.is_empty():
		return
	# 无可强化时仍预选第一件已穿戴（阵心有展示；强化按钮仍走行囊入口）
	var slots := EquipModel.slots_of(_bag)
	for slot in SlotConfig.core():
		var item: Dictionary = slots.get(str(slot.get("id", "")), {})
		if not item.is_empty():
			_enhance_selected_id = str(item.get("id", ""))
			return
	_enhance_selected_id = ""


func _ensure_fx() -> void:
	## 灰盒验证期：不加载水火/阵法特效场景，只保留空宿主。
	if _fx_host == null or not is_instance_valid(_fx_host):
		_fx_host = Node2D.new()
		_fx_host.name = "CaveFxHost"
		if _stage != null:
			_stage.add_child(_fx_host)
	_water_fx = null
	_fire_fx = null
	_array_fx = null


func _attach_fx(existing: Node2D, path: String, node_name: String, at: Vector2) -> Node2D:
	var node := existing
	if node != null and not is_instance_valid(node):
		node = null
	if node == null:
		if not ResourceLoader.exists(path):
			push_warning("CavePage FX missing: %s" % path)
			return null
		var packed := load(path) as PackedScene
		if packed == null:
			push_warning("CavePage FX load failed: %s" % path)
			return null
		node = packed.instantiate() as Node2D
		if node == null:
			push_warning("CavePage FX not Node2D: %s" % path)
			return null
		node.name = node_name
	if node.get_parent() != _fx_host:
		if node.get_parent() != null:
			node.get_parent().remove_child(node)
		_fx_host.add_child(node)
	if node_name != "GardenWaterFx":
		node.position = at
	return node


func _design_to_local(p: Vector2) -> Vector2:
	return p - ORIGIN


func _design_rect(r: Rect2) -> Rect2:
	return Rect2(_design_to_local(r.position), r.size)


func _design_center(r: Rect2) -> Vector2:
	return _design_to_local(r.get_center())


func _clear_stage() -> void:
	for child in _stage.get_children():
		if child == _fx_host:
			continue
		_stage.remove_child(child)
		child.queue_free()


func _on_back() -> void:
	if _mode == MODE_OVERVIEW:
		back_requested.emit()
		return
	_plant_slot = -1
	_mode = MODE_OVERVIEW
	_render()


func _render() -> void:
	_bind_sig = _stable_sig()
	_clear_stage()
	_ensure_fx()
	match _mode:
		MODE_PUPPET:
			_render_puppet()
		MODE_GARDEN:
			_render_garden()
		MODE_ALCHEMY:
			_render_alchemy()
		MODE_FORGE:
			_render_forge()
		MODE_SCRIPTURE:
			_render_scripture()
		MODE_ENHANCE:
			_render_enhance()
		MODE_ARRAY:
			_render_array()
		_:
			_render_overview()
	_sync_alchemy_fire()
	_fx_host.move_to_front()


func _bg(_name: String = "") -> void:
	## 灰盒验证期：不挂庭院精画底图，改纯色底板，只留控件。
	var node := ColorRect.new()
	node.name = "SceneBg"
	node.color = Color(0.90, 0.86, 0.78, 1.0)
	node.mouse_filter = Control.MOUSE_FILTER_IGNORE
	node.position = _design_to_local(Vector2(0, 0))
	node.size = DESIGN
	_stage.add_child(node)


func _hotspot(name: String, rect: Rect2, on_press: Callable, label_text: String = "", kind: String = "ghost") -> Button:
	var btn := Button.new()
	btn.name = name
	btn.focus_mode = Control.FOCUS_NONE
	var local := _design_rect(rect)
	btn.position = local.position
	btn.size = local.size
	btn.custom_minimum_size = local.size
	if label_text.is_empty():
		btn.flat = true
		btn.modulate = Color(1, 1, 1, 0.01)
		btn.text = ""
	else:
		btn.text = label_text
		var style := StyleBoxFlat.new()
		style.bg_color = Color(1.0, 0.973, 0.925, 0.88) if kind != "o" else Color("ff9f43")
		style.border_color = UiTokens.Q_COCOA
		style.set_border_width_all(3)
		style.set_corner_radius_all(28 if kind != "stone" else 18)
		style.content_margin_left = 12
		style.content_margin_right = 12
		btn.add_theme_stylebox_override("normal", style)
		var pressed := style.duplicate() as StyleBoxFlat
		pressed.bg_color = pressed.bg_color.darkened(0.08)
		btn.add_theme_stylebox_override("pressed", pressed)
		btn.add_theme_stylebox_override("hover", style)
		btn.add_theme_stylebox_override("disabled", style)
		btn.add_theme_color_override("font_color", UiTokens.TEXT if kind != "o" else Color.WHITE)
		btn.add_theme_font_size_override("font_size", 28)
	btn.pressed.connect(on_press)
	_stage.add_child(btn)
	return btn


func _chip(text: String, rect: Rect2, name: String = "Chip") -> Label:
	var wrap := PanelContainer.new()
	wrap.name = name
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var local := _design_rect(rect)
	wrap.position = local.position
	wrap.size = local.size
	var style := StyleBoxFlat.new()
	style.bg_color = Color(1.0, 0.973, 0.925, 0.92)
	style.border_color = UiTokens.Q_COCOA
	style.set_border_width_all(2)
	style.set_corner_radius_all(24)
	style.content_margin_left = 14
	style.content_margin_right = 14
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	wrap.add_theme_stylebox_override("panel", style)
	var lab := Label.new()
	lab.text = text
	lab.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lab.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lab.add_theme_font_size_override("font_size", 26)
	lab.add_theme_color_override("font_color", UiTokens.TEXT)
	lab.autowrap_mode = TextServer.AUTOWRAP_OFF
	wrap.add_child(lab)
	_stage.add_child(wrap)
	return lab


func _place_chip(text: String, rect: Rect2, name: String = "PlaceChip", warm: bool = false) -> void:
	## 场所底缘小牌：半透木色，不挡场景。
	var wrap := PanelContainer.new()
	wrap.name = name
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var local := _design_rect(rect)
	wrap.position = local.position
	wrap.size = local.size
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.95, 0.62, 0.28, 0.82) if warm else Color(0.28, 0.18, 0.12, 0.62)
	style.border_color = Color(UiTokens.Q_ORANGE, 0.9) if warm else Color(UiTokens.Q_COCOA, 0.55)
	style.set_border_width_all(2)
	style.set_corner_radius_all(18)
	style.content_margin_left = 10
	style.content_margin_right = 10
	style.content_margin_top = 4
	style.content_margin_bottom = 4
	wrap.add_theme_stylebox_override("panel", style)
	var lab := Label.new()
	lab.text = text
	lab.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lab.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lab.add_theme_font_size_override("font_size", 22)
	lab.add_theme_color_override("font_color", Color(1, 0.97, 0.92, 0.96))
	lab.autowrap_mode = TextServer.AUTOWRAP_OFF
	wrap.add_child(lab)
	_stage.add_child(wrap)


func _status_capsule(card: Dictionary, rect: Rect2) -> void:
	var subtitle := str(card.get("subtitle", ""))
	if subtitle.is_empty():
		return
	var cap := Rect2(rect.position.x + 24, rect.position.y + rect.size.y - 72, rect.size.x - 48, 56)
	_chip(subtitle, cap, "Status_%s" % str(card.get("id", "")))
	if int(card.get("claimable", 0)) > 0 or bool(card.get("can_upgrade", false)):
		var dot := QKit.reddot(28)
		dot.name = "ClaimDot_%s" % str(card.get("id", ""))
		dot.position = _design_to_local(Vector2(rect.position.x + rect.size.x - 56, rect.position.y + 16))
		_stage.add_child(dot)



func _facility_spot(_facility_id: String, _rect: Rect2, _level: int) -> void:
	## 灰盒验证期：不挂 spot 地标贴图。
	return


func _dim_mask(name: String = "CaveDim") -> void:
	## 全屏压暗 + 拦截点击，避免庭院气泡透点。
	var dim := ColorRect.new()
	dim.name = name
	dim.color = OVERLAY_DIM
	dim.mouse_filter = Control.MOUSE_FILTER_STOP
	dim.position = _design_to_local(Vector2(0, 0))
	dim.size = DESIGN
	_stage.add_child(dim)


func _safe_scroll(name: String, design_rect: Rect2) -> ScrollContainer:
	## 内容超高时滚进安全区（顶栏下 / 底栏上）。
	var top := maxf(design_rect.position.y, SAFE_TOP)
	var bottom := minf(design_rect.position.y + design_rect.size.y, SAFE_BOTTOM)
	var local := _design_rect(Rect2(design_rect.position.x, top, design_rect.size.x, maxf(80.0, bottom - top)))
	var sc := ScrollContainer.new()
	sc.name = name
	sc.position = local.position
	sc.size = local.size
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	sc.mouse_filter = Control.MOUSE_FILTER_STOP
	_stage.add_child(sc)
	return sc


func _array_shape_glyph(shape: String, rot: int) -> String:
	var s := shape.to_upper()
	var r := posmod(rot, 4)
	if s == "I":
		return "│" if r % 2 == 0 else "─"
	if s == "L":
		# rot0 N+E=└ · 1 E+S=┌ · 2 S+W=┐ · 3 W+N=┘
		return ["└", "┌", "┐", "┘"][r]
	return s


func _array_shape_caption(shape: String, rot: int) -> String:
	var s := shape.to_upper()
	var r := posmod(rot, 4)
	if s == "I":
		return "直脉·%s" % ("上下" if r % 2 == 0 else "左右")
	if s == "L":
		return "弯脉·%s" % ["上右", "右下", "下左", "左上"][r]
	return "%s·%d" % [s, r]


# ───────── L0 庭院 ─────────

func _render_overview() -> void:
	_bg("dongfu_l0")
	_render_resource_pills()
	_chip("洞府 · 总览", Rect2(48, 280, 600, 72), "HubTitle")
	var scripture: Dictionary = _view.get("scripture", {}) if typeof(_view.get("scripture", null)) == TYPE_DICTIONARY else {}
	var ready := int(scripture.get("claimable", 0))
	_hotspot("Enter_scripture", Rect2(48, 360, 984, 140), func() -> void: _enter_facility("scripture"), "藏经阁\n%s" % ("有研修可领取" if ready > 0 else "用重复技能书研修已会功法"), "o")
	var cards: Dictionary = {}
	for row in _view.get("cards", []):
		if typeof(row) == TYPE_DICTIONARY:
			cards[str((row as Dictionary).get("id", ""))] = row
	_hub_entry("puppet", HS_PUPPET, cards.get("puppet", {"name": "傀儡产线", "subtitle": "肉底座派工"}))
	_hub_entry("garden", HS_GARDEN, cards.get("garden", {"name": "药园", "subtitle": "点种收菜"}))
	_hub_entry("alchemy", HS_ALCHEMY, cards.get("alchemy", {"name": "炼丹", "subtitle": "摸索复炼"}))
	_hub_entry("forge", HS_FORGE, cards.get("forge", {"name": "炼器", "subtitle": "图纸造装"}))
	_array_hub_entry()
	# 迷雾是独立玩法，不经过设施开放检查。
	_hotspot("Enter_fog", HS_FOG, func() -> void: fog_requested.emit(), "迷雾秘境\n探索问心谷", "o")
	_hotspot("Enter_beast", HS_BEAST, func() -> void: beast_requested.emit(), "灵宠\n上阵、注灵、灵棺", "o")


func _hub_entry(id: String, rect: Rect2, card: Dictionary) -> void:
	var title := str(card.get("name", id))
	var sub := str(card.get("subtitle", card.get("blurb", "")))
	var claim := int(card.get("claimable", 0))
	var label := "%s\n%s" % [title, sub]
	if claim > 0:
		label = "%s · 可领%d\n%s" % [title, claim, sub]
	var btn := _hotspot("Enter_%s" % id, rect, func() -> void: _enter_facility(id), label, "o")
	btn.disabled = not bool(_view.get("available", false)) and id != "forge"


func _render_resource_pills() -> void:
	var stones := int(_view.get("spiritStones", 0))
	var wood := int(_view.get("woodCount", 0))
	var wood_name := str(_view.get("woodName", "灵木"))
	var puppet: Dictionary = _view.get("puppet", {}) if typeof(_view.get("puppet", {})) == TYPE_DICTIONARY else {}
	var total := int(puppet.get("total", _view.get("servantTotal", 0)))
	var idle := int(puppet.get("idle", 0))
	var used := maxi(0, total - idle)
	_resource_pill("StonePill", HS_STONE, "icons/res_stone", OfflineView.grouped(float(stones)))
	_resource_pill("WoodPill", HS_WOOD, "icons/icon_lingmu", "%s %d" % [wood_name, wood])
	_resource_pill("ServantPill", HS_SERVANT, "icons/icon_kuilei", "傀儡 %d/%d ·闲%d" % [used, total, idle])


func _resource_pill(name: String, rect: Rect2, icon_path: String, text: String) -> void:
	var wrap := PanelContainer.new()
	wrap.name = name
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var local := _design_rect(rect)
	wrap.position = local.position
	wrap.size = local.size
	var style := StyleBoxFlat.new()
	style.bg_color = Color(1.0, 0.973, 0.925, 0.94)
	style.border_color = UiTokens.Q_COCOA
	style.set_border_width_all(3)
	style.set_corner_radius_all(44)
	style.content_margin_left = 18
	style.content_margin_right = 18
	wrap.add_theme_stylebox_override("panel", style)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	wrap.add_child(row)
	var icon := TextureRect.new()
	icon.custom_minimum_size = Vector2(56, 56)
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var tex: Texture2D = null
	if ArtLib.has_q(icon_path + ".png"):
		tex = ArtLib.q(icon_path)
	elif icon_path.ends_with("res_stone") and ArtLib.has_q("icons/res_stone.png"):
		tex = ArtLib.q("icons/res_stone")
	icon.texture = tex
	row.add_child(icon)
	var lab := Label.new()
	lab.text = text
	lab.add_theme_font_size_override("font_size", 28)
	lab.add_theme_color_override("font_color", UiTokens.TEXT)
	lab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(lab)
	_stage.add_child(wrap)


func _render_alloc_bar() -> void:
	var alloc: Dictionary = _view.get("allocation", {}) if typeof(_view.get("allocation", {})) == TYPE_DICTIONARY else {}
	var garden := int(alloc.get("garden", 0))
	var alchemy := int(alloc.get("alchemy", 0))
	var total := int(_view.get("servantTotal", 0))
	var idle := maxi(0, total - garden - alchemy)
	var wrap := PanelContainer.new()
	wrap.name = "ServantAllocation"
	var local := _design_rect(HS_ALLOC)
	wrap.position = local.position
	wrap.size = local.size
	var style := StyleBoxFlat.new()
	style.bg_color = Color(1.0, 0.973, 0.925, 0.94)
	style.border_color = UiTokens.Q_COCOA
	style.set_border_width_all(3)
	style.set_corner_radius_all(28)
	style.content_margin_left = 16
	style.content_margin_right = 16
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	wrap.add_theme_stylebox_override("panel", style)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	wrap.add_child(row)
	row.add_child(_alloc_side("药园", "garden", garden, idle))
	var mid := Label.new()
	var assign_cost := int(_view.get("servantAssignLingshi", 0))
	mid.text = ("闲置 %d" % idle) if assign_cost <= 0 else ("闲置 %d·上工%d灵石" % [idle, assign_cost])
	mid.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	mid.add_theme_font_size_override("font_size", 28)
	mid.add_theme_color_override("font_color", UiTokens.TEXT_MUTED)
	mid.custom_minimum_size = Vector2(180, 0)
	row.add_child(mid)
	row.add_child(_alloc_side("炼丹", "alchemy", alchemy, idle))
	_stage.add_child(wrap)


func _alloc_side(title: String, key: String, value: int, idle: int) -> Control:
	var box := HBoxContainer.new()
	box.add_theme_constant_override("separation", 6)
	var lab := Label.new()
	lab.text = "%s %d" % [title, value]
	lab.add_theme_font_size_override("font_size", 28)
	lab.add_theme_color_override("font_color", UiTokens.TEXT)
	lab.custom_minimum_size = Vector2(140, 0)
	box.add_child(lab)
	var minus := QKit.button("-", "m", 56, 28)
	minus.name = "AllocMinus_%s" % key
	minus.custom_minimum_size = Vector2(72, 72)
	minus.disabled = value <= 0
	minus.pressed.connect(func() -> void: _shift_allocation(key, -1))
	box.add_child(minus)
	var plus := QKit.button("+", "o", 56, 28)
	plus.name = "AllocPlus_%s" % key
	plus.custom_minimum_size = Vector2(72, 72)
	plus.disabled = idle <= 0
	plus.pressed.connect(func() -> void: _shift_allocation(key, 1))
	box.add_child(plus)
	return box


func _shift_allocation(key: String, delta: int) -> void:
	var alloc: Dictionary = _view.get("allocation", {}) if typeof(_view.get("allocation", {})) == TYPE_DICTIONARY else {}
	var garden := int(alloc.get("garden", 0))
	var alchemy := int(alloc.get("alchemy", 0))
	if key == "garden":
		garden += delta
	else:
		alchemy += delta
	action_requested.emit("dongfu_allocate", {"garden": garden, "alchemy": alchemy})


func _render_scripture() -> void:
	_bg()
	_hotspot("Back_scripture", HS_BACK, _on_back, "返回", "g")
	var scripture: Dictionary = _view.get("scripture", {}) if typeof(_view.get("scripture", null)) == TYPE_DICTIONARY else {}
	var skills: Array = scripture.get("skills", []) if typeof(scripture.get("skills", null)) == TYPE_ARRAY else []
	var scroll := ScrollContainer.new()
	scroll.name = "ScriptureScroll"
	var local := _design_rect(Rect2(36, 380, 1008, 1560))
	scroll.position = local.position
	scroll.size = local.size
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_stage.add_child(scroll)
	var box := VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 16)
	box.custom_minimum_size.x = local.size.x - 8
	scroll.add_child(box)
	box.add_child(UiKit.label("队列 %d/%d，和炼丹共用" % [int(scripture.get("open", 0)), maxi(int(scripture.get("queueLength", 1)), 1)], 32, UiTokens.TEXT))
	if skills.is_empty():
		box.add_child(UiKit.wrap_label("先学会一门功法。重复的技能书可以在这里研修到小成、大成。", 30, UiTokens.TEXT_MUTED))
		return
	for row in skills:
		if typeof(row) == TYPE_DICTIONARY:
			box.add_child(_scripture_row(row))


func _scripture_row(row: Dictionary) -> Control:
	var panel := PanelContainer.new()
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	panel.add_theme_stylebox_override("panel", QSkin.custom(UiTokens.Q_CARD, UiTokens.Q_COCOA, 3, 24, 4, 16, 12))
	var body := VBoxContainer.new()
	body.add_theme_constant_override("separation", 8)
	panel.add_child(body)
	body.add_child(QKit.title("%s · %s" % [str(row.get("name", "")), str(row.get("masteryName", "入门"))], 36, UiTokens.TEXT))
	body.add_child(UiKit.wrap_label(str(row.get("note", "")), 28, UiTokens.TEXT_MUTED))
	if row.has("nowSeconds") and row.has("nextSeconds"):
		body.add_child(UiKit.label("正在运转。当前首领约 %.1f 秒，研修后约 %.1f 秒" % [float(row.get("nowSeconds", 0)), float(row.get("nextSeconds", 0))], 28, UiTokens.TEXT))
	var job: Dictionary = row.get("job", {}) if typeof(row.get("job", null)) == TYPE_DICTIONARY else {}
	if not job.is_empty():
		var ready := str(job.get("status", "")) == "ready"
		var button := QKit.button("领取" if ready else "取消", "o" if ready else "g", 100, 36)
		button.size_flags_horizontal = Control.SIZE_SHRINK_END
		var job_id := str(job.get("id", ""))
		if ready:
			button.pressed.connect(func() -> void: action_requested.emit("scripture_claim", {"jobId": job_id}))
		else:
			button.pressed.connect(func() -> void: action_requested.emit("scripture_cancel", {"jobId": job_id}))
		body.add_child(button)
	elif int(row.get("nextMastery", -1)) >= 0:
		var need := int(row.get("booksNeed", 1))
		var have := int(row.get("booksHave", 0))
		var minutes := maxi(1, int(round(float(row.get("seconds", 0)) / 60.0)))
		body.add_child(UiKit.label("到%s需要 %d 本技能书（现有 %d），约 %d 分钟" % [str(row.get("nextName", "")), need, have, minutes], 28, UiTokens.TEXT))
		var button := QKit.button("研修", "o", 100, 36)
		button.disabled = have < need
		var slug := str(row.get("skillSlug", ""))
		button.pressed.connect(func() -> void: action_requested.emit("scripture_start", {"skillSlug": slug}))
		body.add_child(button)
	else:
		body.add_child(UiKit.label("已经大成", 28, UiTokens.TEXT_MUTED))
	return panel


func _enter_facility(id: String) -> void:
	if id in ["puppet", "garden", "alchemy", "forge"] and not bool(_view.get("available", false)):
		action_requested.emit("toast", {"text": str(_view.get("hint", "洞府尚未开放"))})
		return
	match id:
		"puppet":
			_mode = MODE_PUPPET
			_render()
		"garden":
			_plant_slot = -1
			_mode = MODE_GARDEN
			_render()
		"alchemy":
			if _alchemy_slots.is_empty():
				_alchemy_slots = [{}, {}, {}]
			_mode = MODE_ALCHEMY
			_render()
		"forge":
			_forge_blueprint = ""
			_forge_picked.clear()
			_mode = MODE_FORGE
			_render()
		"scripture":
			_mode = MODE_SCRIPTURE
			_render()
		"enhance":
			action_requested.emit("toast", {"text": "强化请走行囊装备界面"})
		"array":
			_enter_array()
		_:
			pass


# ───────── L1 药园 ─────────

func _render_garden() -> void:
	_bg("dongfu_garden_l1")
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	var level := int(_view.get("gardenLevel", 1))
	_title_label = _chip("药园 Lv%d" % level, Rect2(140, 250, 420, 88), "CaveTitle")
	var upgrades: Dictionary = _view.get("upgrades", {}) if typeof(_view.get("upgrades", {})) == TYPE_DICTIONARY else {}
	var g_up: Dictionary = upgrades.get("garden", {}) if typeof(upgrades.get("garden", {})) == TYPE_DICTIONARY else {}
	var up := _hotspot("Upgrade_garden", HS_UPGRADE, func() -> void: action_requested.emit("dongfu_upgrade", {"facility": "garden"}), "升级", "o")
	up.disabled = not bool(g_up.get("canUpgrade", false))
	var claimable := int((_view.get("claimable", {}) as Dictionary).get("plots", 0))
	var claim_all := _hotspot("GardenClaimAll", HS_CLAIM_ALL, func() -> void: action_requested.emit("garden_claim", {}), "一键领取", "o")
	claim_all.disabled = claimable <= 0
	_chip("与傀儡产线独立", Rect2(320, 362, 300, 68), "GardenIndepHint")

	var plots: Array = _view.get("plots", [])
	for i in range(mini(4, maxi(plots.size(), HS_PLOTS.size()))):
		var rect: Rect2 = HS_PLOTS[i]
		var plot: Dictionary = plots[i] if i < plots.size() and typeof(plots[i]) == TYPE_DICTIONARY else {"slot": i, "status": "empty", "line": "空畦 · 点击种植", "title": "地块 %d" % (i + 1)}
		_render_plot_ridge(plot, rect)

	# 成鹏确认：本页下方列可用种子，点击种入选中空地/首个空地；不弹背包。
	_chip("下方点种子种入空地" if _plant_slot < 0 else "已选地块 %d · 点种子种植" % (_plant_slot + 1), Rect2(48, 1580, 984, 64), "SeedBarHint")
	_render_seed_bar_inline()


func _render_plot_ridge(plot: Dictionary, rect: Rect2) -> void:
	## v3：勿用大椭圆盖作物。空畦=中心虚线小坑；生长/成熟=贴作物旁小 chip。
	var slot := int(plot.get("slot", 0))
	var status := str(plot.get("status", "empty"))
	var selected := _plant_slot == slot
	var local := _design_rect(rect)
	if status == "empty":
		# 虚线小坑：热区中心一小圈，不盖整垄
		var pit_sz := Vector2(minf(local.size.x, local.size.y) * 0.42, minf(local.size.x, local.size.y) * 0.34)
		var pit := Panel.new()
		pit.name = "PlotPit_%d" % slot
		pit.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pit.position = local.position + (local.size - pit_sz) * 0.5
		pit.size = pit_sz
		var style := StyleBoxFlat.new()
		style.bg_color = Color(0.42, 0.32, 0.22, 0.18 if selected else 0.10)
		style.border_color = Color(UiTokens.Q_ORANGE, 0.90) if selected else Color(0.55, 0.42, 0.30, 0.55)
		style.set_border_width_all(3 if selected else 2)
		style.set_corner_radius_all(int(minf(pit_sz.x, pit_sz.y) * 0.48))
		pit.add_theme_stylebox_override("panel", style)
		_stage.add_child(pit)
		_place_chip("选择下方种子" if selected else "点击种植", Rect2(
			rect.position.x + rect.size.x * 0.12,
			rect.position.y + rect.size.y * 0.55,
			rect.size.x * 0.76,
			44
		), "PlotChip_%d" % slot, false)
	else:
		# 生长/成熟：仅小状态 chip，不画满格椭圆卡
		var chip_text := _plot_chip_text(plot)
		var chip_w := minf(rect.size.x * 0.72, 180.0)
		_place_chip(chip_text, Rect2(
			rect.position.x + (rect.size.x - chip_w) * 0.5,
			rect.position.y + 8,
			chip_w,
			44
		), "PlotChip_%d" % slot, status == "ready")
		if status == "ready":
			var glow := Panel.new()
			glow.name = "PlotReadyGlow_%d" % slot
			glow.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var gsz := Vector2(local.size.x * 0.55, local.size.y * 0.45)
			glow.position = local.position + (local.size - gsz) * 0.5
			glow.size = gsz
			var gs := StyleBoxFlat.new()
			gs.bg_color = Color(1.0, 0.72, 0.25, 0.12)
			gs.border_color = Color(UiTokens.Q_ORANGE, 0.55)
			gs.set_border_width_all(2)
			gs.set_corner_radius_all(int(minf(gsz.x, gsz.y) * 0.48))
			glow.add_theme_stylebox_override("panel", gs)
			_stage.add_child(glow)
			var dot := QKit.reddot(22)
			dot.position = local.position + Vector2(local.size.x * 0.72, local.size.y * 0.18)
			_stage.add_child(dot)
	# 透明热区盖在畦上；浇水 FX 用 HS_PLOTS 中心
	_hotspot("PlotTap_%d" % slot, rect, func() -> void: _on_plot_tap(slot, status))


func _on_plot_tap(slot: int, status: String) -> void:
	match status:
		"empty":
			_plant_slot = slot
			_render()
		"ready":
			action_requested.emit("garden_claim", {"slot": slot})
		_:
			action_requested.emit("toast", {"text": "还在生长中"})


func _render_seed_bar_inline() -> void:
	# 本页下方选种条：复用抽屉实现（成鹏确认不弹背包）
	_render_seed_drawer()


func _first_empty_plot() -> int:
	var plots: Array = _view.get("plots", [])
	for i in range(plots.size()):
		var plot: Variant = plots[i]
		if typeof(plot) != TYPE_DICTIONARY:
			continue
		if str((plot as Dictionary).get("status", "")) == "empty":
			return int((plot as Dictionary).get("slot", i))
	return -1


func _render_seed_drawer() -> void:
	var seeds: Array = _view.get("seeds", [])
	# 安全区：抽屉顶不低于 SAFE_TOP，底不超过 SAFE_BOTTOM（底栏顶）。
	var drawer_top := 1580.0
	var drawer_h := minf(360.0, SAFE_BOTTOM - drawer_top - 8.0)
	if drawer_h < 200.0:
		drawer_top = SAFE_BOTTOM - 360.0
		drawer_h = 360.0
	var drawer := PanelContainer.new()
	drawer.name = "SeedPicker"
	drawer.mouse_filter = Control.MOUSE_FILTER_STOP
	var local := _design_rect(Rect2(0, drawer_top, 1080, drawer_h))
	drawer.position = local.position
	drawer.size = local.size
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.42, 0.30, 0.20, 0.92)
	style.border_color = Color(UiTokens.Q_COCOA, 0.55)
	style.set_border_width_all(3)
	style.set_corner_radius_all(28)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	drawer.add_theme_stylebox_override("panel", style)
	_stage.add_child(drawer)
	var seed_hint := str(_view.get("seedHint", ""))
	var hint := Label.new()
	if not seed_hint.is_empty():
		hint.text = seed_hint
	elif _plant_slot < 0:
		hint.text = "先点空畦再选种"
	else:
		hint.text = "为地块 %d 选种子" % (_plant_slot + 1)
	hint.position = _design_to_local(Vector2(48, drawer_top + 16))
	hint.size = Vector2(984, 40)
	hint.add_theme_font_size_override("font_size", 26)
	hint.add_theme_color_override("font_color", Color(1, 0.97, 0.92, 0.95))
	hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_stage.add_child(hint)
	var bag_y := drawer_top + 70.0
	for i in range(HS_SEEDS.size()):
		var base: Rect2 = HS_SEEDS[i]
		var rect := Rect2(base.position.x, bag_y, base.size.x, minf(base.size.y, drawer_h - 90.0))
		var seed: Dictionary = seeds[i] if i < seeds.size() and typeof(seeds[i]) == TYPE_DICTIONARY else {}
		var have := int(seed.get("have", 0))
		var can_buy := bool(seed.get("canBuy", false))
		var label := str(seed.get("name", "空袋")) if not seed.is_empty() else "—"
		var btn_text := "—"
		if not seed.is_empty():
			if have > 0:
				btn_text = "%s\n×%d" % [label, have]
			elif can_buy:
				btn_text = "%s\n兑 %d石" % [label, int(seed.get("buyStones", 0))]
			else:
				btn_text = "%s\n×0" % label
		var btn := _hotspot("SeedBag_%d" % i, rect, func() -> void: _on_seed_tap(seed), btn_text, "ghost")
		btn.disabled = seed.is_empty() or (have <= 0 and not can_buy)
		btn.modulate = Color(1, 1, 1, 1)
		var bag_style := StyleBoxFlat.new()
		bag_style.bg_color = Color(0.92, 0.82, 0.62, 0.92)
		bag_style.border_color = UiTokens.Q_COCOA
		bag_style.set_border_width_all(3)
		bag_style.set_corner_radius_all(22)
		btn.add_theme_stylebox_override("normal", bag_style)
		btn.add_theme_stylebox_override("pressed", bag_style)
		btn.add_theme_stylebox_override("hover", bag_style)
		btn.add_theme_stylebox_override("disabled", bag_style)
		btn.add_theme_color_override("font_color", UiTokens.TEXT if have > 0 or can_buy else UiTokens.TEXT_MUTED)
		btn.add_theme_font_size_override("font_size", 26)


func _on_seed_tap(seed: Dictionary) -> void:
	if seed.is_empty():
		return
	var have := int(seed.get("have", 0))
	var can_buy := bool(seed.get("canBuy", false))
	var slug := str(seed.get("seedSlug", ""))
	if have <= 0:
		if can_buy:
			action_requested.emit("garden_buy_seed", {"seedSlug": slug})
		else:
			action_requested.emit("toast", {"text": "行囊里没有这颗种子"})
		return
	var slot := _plant_slot
	if slot < 0:
		slot = _first_empty_plot()
	if slot < 0:
		action_requested.emit("toast", {"text": "没有空地，请先领取或升级加地"})
		return
	_plant_slot = -1
	_play_water_at_slot(slot)
	action_requested.emit("garden_plant", {"slot": slot, "seedSlug": slug})


func _play_water_at_slot(slot: int) -> void:
	_ensure_fx()
	if _water_fx == null:
		return
	var idx := clampi(slot, 0, HS_PLOTS.size() - 1)
	var at := _design_center(HS_PLOTS[idx])
	_water_fx.visible = true
	if _water_fx.has_method("play_water"):
		if _water_fx.is_node_ready():
			_water_fx.call("play_water", at)
		else:
			_water_fx.call_deferred("play_water", at)


# ───────── L1 炼丹 ─────────

func _render_alchemy() -> void:
	_bg("dongfu_alchemy_l1")
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	var level := int(_view.get("alchemyLevel", 1))
	_chip("炼丹 Lv%d" % level, Rect2(140, 250, 420, 88), "CaveTitle")
	var upgrades: Dictionary = _view.get("upgrades", {}) if typeof(_view.get("upgrades", {})) == TYPE_DICTIONARY else {}
	var a_up: Dictionary = upgrades.get("alchemy", {}) if typeof(upgrades.get("alchemy", {})) == TYPE_DICTIONARY else {}
	var up := _hotspot("Upgrade_alchemy", HS_UPGRADE, func() -> void: action_requested.emit("dongfu_upgrade", {"facility": "alchemy"}), "升级", "o")
	up.disabled = not bool(a_up.get("canUpgrade", false))

	# 灰盒验证期：不挂炼丹炉地标

	var jobs: Array = _view.get("alchemy", [])
	var queue_len := int(_view.get("alchemyQueueLength", 2))
	for i in range(HS_TRAYS.size()):
		var rect: Rect2 = HS_TRAYS[i]
		var job: Dictionary = jobs[i] if i < jobs.size() and typeof(jobs[i]) == TYPE_DICTIONARY else {}
		_render_alchemy_tray(i, rect, job, i >= queue_len)

	# 分层：材料槽 → 试炼/复炼/清空 → 开始炼制 → 材料条；整体落在安全区内可滚。
	_render_alchemy_slots_and_bar()
	var recipes: Array = _view.get("recipes", [])
	var craftable: Array = []
	for r in recipes:
		if typeof(r) == TYPE_DICTIONARY and not bool((r as Dictionary).get("locked", false)):
			craftable.append(r)
	var queue_full := jobs.size() >= queue_len
	for i in range(mini(2, craftable.size())):
		var recipe: Dictionary = craftable[i] if typeof(craftable[i]) == TYPE_DICTIONARY else {}
		_render_recipe_cta(i, recipe, queue_full)


func _render_alchemy_slots_and_bar() -> void:
	## 三槽 + 试炼/复炼/清空；下方本页材料条点入槽，不弹背包。Y 分层，勿与配方行叠字。
	if _alchemy_slots.size() < 3:
		_alchemy_slots = [{}, {}, {}]
	var trial: Dictionary = _view.get("trial", {}) if typeof(_view.get("trial", {})) == TYPE_DICTIONARY else {}
	var left := int(trial.get("left", 0))
	# 托盘底约 1310；本区从 1340 起分层，底不超过 SAFE_BOTTOM。
	var y_hint := 1340.0
	var y_slots := 1404.0
	var y_ops := 1520.0
	var y_recipe0 := 1630.0
	var y_mat_title := 1860.0
	var y_mat := 1920.0
	if y_mat + 160.0 > SAFE_BOTTOM - 8.0:
		var overflow := (y_mat + 160.0) - (SAFE_BOTTOM - 8.0)
		y_hint -= overflow
		y_slots -= overflow
		y_ops -= overflow
		y_recipe0 -= overflow
		y_mat_title -= overflow
		y_mat -= overflow
	_alchemy_recipe_y0 = y_recipe0
	_chip("材料槽（点下方放入）· 试炼剩%d" % left, Rect2(48, y_hint, 700, 56), "SlotHint")
	var slot_rects := [
		Rect2(48, y_slots, 300, 96),
		Rect2(390, y_slots, 300, 96),
		Rect2(732, y_slots, 300, 96),
	]
	for i in range(3):
		var cell: Dictionary = _alchemy_slots[i] if typeof(_alchemy_slots[i]) == TYPE_DICTIONARY else {}
		var slug := str(cell.get("itemSlug", ""))
		var label := "空槽"
		if not slug.is_empty():
			label = "%s×%d" % [slug, int(cell.get("count", 1))]
			for mat in _view.get("alchemyMaterials", []):
				if typeof(mat) == TYPE_DICTIONARY and str((mat as Dictionary).get("itemSlug", "")) == slug:
					label = "%s×%d" % [str((mat as Dictionary).get("name", slug)), int(cell.get("count", 1))]
					break
		_hotspot("AlchemySlot_%d" % i, slot_rects[i], func() -> void: pass, label, "ghost")
	_hotspot("AlchemyTrial", Rect2(48, y_ops, 300, 88), func() -> void: _alchemy_trial_emit(), "试炼", "o")
	_hotspot("AlchemyRepeat", Rect2(390, y_ops, 300, 88), func() -> void: _alchemy_repeat_emit(), "一键复炼", "o")
	_hotspot("AlchemyClear", Rect2(732, y_ops, 300, 88), func() -> void: _alchemy_clear_slots(), "清空", "ghost")
	_chip("当前能用材料", Rect2(48, y_mat_title, 500, 48), "MatBarTitle")
	var mats: Array = _view.get("alchemyMaterials", [])
	for i in range(HS_MAT_BAR.size()):
		var rect: Rect2 = HS_MAT_BAR[i]
		rect.position.y = y_mat
		rect.size.y = mini(rect.size.y, SAFE_BOTTOM - y_mat - 8.0)
		var mat: Dictionary = mats[i] if i < mats.size() and typeof(mats[i]) == TYPE_DICTIONARY else {}
		var label := "—"
		if not mat.is_empty():
			label = "%s ×%d" % [str(mat.get("name", "")), int(mat.get("have", 0))]
		var btn := _hotspot("AlchemyMat_%d" % i, rect, func() -> void: _alchemy_put_material(mat), label, "ghost")
		btn.disabled = mat.is_empty() or int(mat.get("have", 0)) <= 0


func _open_trial_picker(_slot_n: int, _left: int) -> void:
	_alchemy_trial_emit()

func _render_alchemy_tray(index: int, rect: Rect2, job: Dictionary, locked: bool) -> void:
	## 空/锁托盘：低透明木描边，不盖场景托盘；忙/可领：紧凑状态 chip。
	var local := _design_rect(rect)
	var outline := Panel.new()
	outline.name = "TrayOutline_%d" % index
	outline.mouse_filter = Control.MOUSE_FILTER_IGNORE
	outline.position = local.position
	outline.size = local.size
	var style := StyleBoxFlat.new()
	var ready := (not job.is_empty()) and str(job.get("status", "")) == "ready"
	if locked or job.is_empty():
		style.bg_color = Color(0.42, 0.30, 0.18, 0.10)
		style.border_color = Color(0.55, 0.40, 0.26, 0.45)
		style.set_border_width_all(2)
	elif ready:
		style.bg_color = Color(1.0, 0.72, 0.25, 0.16)
		style.border_color = Color(UiTokens.Q_ORANGE, 0.85)
		style.set_border_width_all(3)
	else:
		style.bg_color = Color(0.55, 0.30, 0.15, 0.12)
		style.border_color = Color(0.85, 0.45, 0.22, 0.55)
		style.set_border_width_all(2)
	style.set_corner_radius_all(28)
	outline.add_theme_stylebox_override("panel", style)
	_stage.add_child(outline)
	var chip_text := _tray_chip_text(job, locked)
	_place_chip(chip_text, Rect2(
		rect.position.x + 16,
		rect.position.y + rect.size.y - 72,
		rect.size.x - 32,
		56
	), "TrayChip_%d" % index, ready)
	if ready:
		var dot := QKit.reddot(24)
		dot.position = local.position + Vector2(local.size.x - 36, 10)
		_stage.add_child(dot)
	_hotspot("TrayTap_%d" % index, rect, func() -> void: _on_tray_tap(job, locked))


func _on_tray_tap(job: Dictionary, locked: bool) -> void:
	if locked:
		action_requested.emit("toast", {"text": "升级炼丹房可解锁队列"})
		return
	if job.is_empty():
		action_requested.emit("toast", {"text": "先选下方配方"})
		return
	if str(job.get("status", "")) == "ready":
		_ensure_fx()
		if _fire_fx != null and _fire_fx.has_method("play_claim"):
			_fire_fx.visible = true
			if _fire_fx.is_node_ready():
				_fire_fx.call("play_claim")
			else:
				_fire_fx.call_deferred("play_claim")
		action_requested.emit("alchemy_claim", {"jobId": str(job.get("id", ""))})
	else:
		action_requested.emit("toast", {"text": str(job.get("line", "炼制中"))})


func _render_recipe_cta(index: int, recipe: Dictionary, queue_full: bool) -> void:
	if recipe.is_empty():
		return
	var can := bool(recipe.get("canCraft", false)) and not queue_full
	var label := "开始炼制" if index == 0 and can else ("入队" if can else ("不足" if not bool(recipe.get("canCraft", false)) else "队列满"))
	# 叠在材料槽/操作钮下方，勿再用旧石台 HS_RECIPE_*（会与槽位叠字）。
	var row_y := _alchemy_recipe_y0 + index * 110.0
	var row := Rect2(48, row_y, 984, 100)
	var cta_rect := Rect2(780, row_y + 14, 220, 72)
	_chip("%s · %s" % [str(recipe.get("title", "")), str(recipe.get("costLine", ""))], Rect2(row.position.x, row.position.y + 14, 700, 72), "Recipe_%s" % str(recipe.get("recipeSlug", index)))
	var cta := _hotspot("RecipeCta_%d" % index, cta_rect, func() -> void:
		if not can:
			action_requested.emit("toast", {"text": "材料不足" if not bool(recipe.get("canCraft", false)) else "炼丹队列已满"})
			return
		_ensure_fx()
		if _fire_fx != null and _fire_fx.has_method("set_alchemy_on"):
			_fire_fx.visible = true
			if _fire_fx.is_node_ready():
				_fire_fx.call("set_alchemy_on", true)
			else:
				_fire_fx.call_deferred("set_alchemy_on", true)
		_alchemy_last_recipe = str(recipe.get("recipeSlug", ""))
		action_requested.emit("alchemy_start", {"recipeSlug": _alchemy_last_recipe})
	, label, "stone")
	cta.disabled = not can
	cta.modulate = Color(1, 1, 1, 1)
	var st := StyleBoxFlat.new()
	st.bg_color = UiTokens.Q_ORANGE if can else UiTokens.Q_GREY
	st.border_color = UiTokens.Q_COCOA
	st.set_border_width_all(3)
	st.set_corner_radius_all(16)
	cta.add_theme_stylebox_override("normal", st)
	cta.add_theme_stylebox_override("pressed", st)
	cta.add_theme_stylebox_override("hover", st)
	cta.add_theme_stylebox_override("disabled", st)
	cta.add_theme_color_override("font_color", Color.WHITE)
	cta.add_theme_font_size_override("font_size", 26)


func _sync_alchemy_fire() -> void:
	_ensure_fx()
	var on := false
	if _mode == MODE_ALCHEMY:
		for job in _view.get("alchemy", []):
			if typeof(job) == TYPE_DICTIONARY and str((job as Dictionary).get("status", "")) == "crafting":
				on = true
				break
	if _fire_fx != null and _fire_fx.has_method("set_alchemy_on"):
		if _fire_fx.is_node_ready():
			_fire_fx.call("set_alchemy_on", on)
		else:
			_fire_fx.call_deferred("set_alchemy_on", on)
	if _fire_fx != null:
		_fire_fx.visible = _mode == MODE_ALCHEMY
	if _water_fx != null:
		_water_fx.visible = _mode == MODE_GARDEN or _mode == MODE_OVERVIEW
	if _array_fx != null:
		_array_fx.visible = _mode == MODE_ENHANCE


# ───────── L1 强化（场所壳，规则仍走行囊强化） ─────────

func _render_enhance() -> void:
	_bg("dongfu_enhance_l1")
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	_chip("强化阵", Rect2(400, 248, 280, 88), "CaveTitle")
	# 灰盒验证期：不挂阵法地标
	var worn := EquipModel.slots_of(_bag) if _bag != null else {}
	var core := SlotConfig.core()
	for i in range(mini(HS_EQ_RING.size(), core.size())):
		var slot_cfg: Dictionary = core[i]
		var slot_id := str(slot_cfg.get("id", ""))
		var item: Dictionary = worn.get(slot_id, {}) if typeof(worn.get(slot_id, {})) == TYPE_DICTIONARY else {}
		_ring_cell(i, slot_cfg, item)
	_render_array_heart()
	_render_enhance_cost()
	var btn := _hotspot("EnhanceBtn", HS_ENHANCE_BTN, func() -> void: _emit_enhance(false), "强化", "stone")
	btn.modulate = Color(1, 1, 1, 1)
	_style_rune(btn, true)
	var btn2 := _hotspot("EnhanceMax", HS_ENHANCE_MAX, func() -> void: _emit_enhance(true), "一键强化", "stone")
	btn2.modulate = Color(1, 1, 1, 1)
	_style_rune(btn2, true)
	if _array_fx != null:
		_array_fx.position = _design_center(HS_ARRAY_HEART)
		# 成功闪锚在阵心，勿盖底栏 y≥2124
		_array_fx.visible = true
		if _array_fx.position.y > 2124.0 - ORIGIN.y:
			_array_fx.position.y = 2124.0 - ORIGIN.y


func _ring_cell(index: int, slot_cfg: Dictionary, item: Dictionary) -> void:
	var rect: Rect2 = HS_EQ_RING[index]
	var local := _design_rect(rect)
	var selected := (not item.is_empty()) and str(item.get("id", "")) == _enhance_selected_id
	var btn := Button.new()
	btn.name = "EqRing_%d" % index
	btn.focus_mode = Control.FOCUS_NONE
	btn.flat = true
	btn.text = ""
	btn.position = local.position
	btn.size = local.size
	btn.custom_minimum_size = local.size
	btn.clip_contents = true
	var rarity := int(item.get("rarity", -1)) if not item.is_empty() else -1
	var art := KitStyle.icon_for(item) if not item.is_empty() else {"texture": null, "tint": false}
	var tex: Texture2D = art.get("texture", null) as Texture2D
	if tex == null and item.is_empty():
		var slot_tex := ArtLib.icon(ArtLib.slot_icon_name(str(slot_cfg.get("id", ""))))
		tex = slot_tex
	var tint := Color.WHITE
	if bool(art.get("tint", false)) and not item.is_empty():
		tint = UiTokens.rarity_color(rarity).darkened(0.15)
	elif item.is_empty():
		tint = Color(UiTokens.TEXT_DISABLED, 0.55)
	var level := ("+%d" % int(item.get("enhance", 0))) if not item.is_empty() and int(item.get("enhance", 0)) > 0 else ""
	var slot_view := QKit.slot(tex, rarity, int(local.size.x), "", level, tint, false)
	slot_view.name = "EqRingArt_%d" % index
	slot_view.set_anchors_preset(Control.PRESET_FULL_RECT)
	slot_view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	btn.add_child(slot_view)
	if item.is_empty():
		var glyph := Label.new()
		glyph.text = str(slot_cfg.get("glyph", "·"))
		glyph.set_anchors_preset(Control.PRESET_FULL_RECT)
		glyph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		glyph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		glyph.add_theme_font_size_override("font_size", 36)
		glyph.add_theme_color_override("font_color", UiTokens.TEXT_DISABLED)
		glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.add_child(glyph)
	if selected:
		var ring := Panel.new()
		ring.name = "EqRingSel_%d" % index
		ring.set_anchors_preset(Control.PRESET_FULL_RECT)
		ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var st := StyleBoxFlat.new()
		st.bg_color = Color(1, 1, 1, 0)
		st.border_color = UiTokens.Q_ORANGE
		st.set_border_width_all(4)
		st.set_corner_radius_all(18)
		ring.add_theme_stylebox_override("panel", st)
		btn.add_child(ring)
	var item_id := str(item.get("id", ""))
	var slot_id := str(slot_cfg.get("id", ""))
	btn.pressed.connect(func() -> void: _on_ring_tap(slot_id, item_id))
	_stage.add_child(btn)


func _on_ring_tap(_slot_id: String, item_id: String) -> void:
	if item_id.is_empty():
		action_requested.emit("toast", {"text": "该部位未穿戴装备"})
		return
	if _enhance_selected_id == item_id:
		return
	_enhance_selected_id = item_id
	_render()


func _render_array_heart() -> void:
	var item := _bag.find(_enhance_selected_id) if _bag != null and not _enhance_selected_id.is_empty() else {}
	if item.is_empty():
		_chip("选中装备", HS_ARRAY_HEART, "ArrayHeart")
		return
	var local := _design_rect(HS_ARRAY_HEART)
	var wrap := Control.new()
	wrap.name = "ArrayHeart"
	wrap.position = local.position
	wrap.size = local.size
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var art := KitStyle.icon_for(item)
	var tex: Texture2D = art.get("texture", null) as Texture2D
	var rarity := int(item.get("rarity", 0))
	var tint := UiTokens.rarity_color(rarity).darkened(0.1) if bool(art.get("tint", false)) else Color.WHITE
	var level := ("+%d" % int(item.get("enhance", 0))) if int(item.get("enhance", 0)) > 0 else ""
	var slot_view := QKit.slot(tex, rarity, int(minf(local.size.x, local.size.y)), "", level, tint, false)
	slot_view.set_anchors_preset(Control.PRESET_FULL_RECT)
	slot_view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.add_child(slot_view)
	var name_lab := Label.new()
	name_lab.text = str(item.get("name", ""))
	name_lab.position = Vector2(0, local.size.y - 4)
	name_lab.size = Vector2(local.size.x, 40)
	name_lab.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	name_lab.add_theme_font_size_override("font_size", 24)
	name_lab.add_theme_color_override("font_color", UiTokens.TEXT)
	name_lab.add_theme_color_override("font_outline_color", Color(1, 0.973, 0.925, 0.95))
	name_lab.add_theme_constant_override("outline_size", 6)
	name_lab.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.add_child(name_lab)
	_stage.add_child(wrap)


func _render_enhance_cost() -> void:
	var item := _bag.find(_enhance_selected_id) if _bag != null and not _enhance_selected_id.is_empty() else {}
	if item.is_empty():
		_chip("点选环上已穿戴装备", Rect2(120, 1280, 840, 88), "EnhanceCost")
		return
	var unit := "炼器精粹" if _bag.uses_essence else "强化经验"
	var have := int(_bag.enhance_exp)
	var need := int(item.get("enhance_cost", 0))
	var level := int(item.get("enhance", 0))
	var can := BagModel.can_enhance(item)
	var text := "%s %s · +%d→+%d" % [unit, QKit.have_need(have, need), level, level + 1] if can else "%s · 已达上限或需突破" % str(item.get("name", "装备"))
	_chip(text, Rect2(120, 1280, 840, 88), "EnhanceCost")


func _style_rune(btn: Button, enabled: bool) -> void:
	var st := StyleBoxFlat.new()
	st.bg_color = Color("ff9f43") if enabled else UiTokens.Q_GREY
	st.border_color = UiTokens.Q_COCOA
	st.set_border_width_all(4)
	st.set_corner_radius_all(18)
	btn.add_theme_stylebox_override("normal", st)
	btn.add_theme_stylebox_override("pressed", st)
	btn.add_theme_stylebox_override("hover", st)
	btn.add_theme_color_override("font_color", Color.WHITE)
	btn.add_theme_font_size_override("font_size", 32)


func _emit_enhance(to_max: bool = false) -> void:
	if _enhance_selected_id.is_empty():
		action_requested.emit("toast", {"text": "先点选环上已穿戴装备"})
		return
	var item := _bag.find(_enhance_selected_id) if _bag != null else {}
	if item.is_empty():
		action_requested.emit("toast", {"text": "装备不在行囊"})
		return
	if not BagModel.can_enhance(item):
		action_requested.emit("toast", {"text": "该装备已达上限或需先突破"})
		return
	# 乐观播阵线成功闪；真正强化由 play_screen 调现有 enhance API，成功留洞府
	_ensure_fx()
	if _array_fx != null and _array_fx.has_method("play_enhance_success"):
		var at := _design_center(HS_ARRAY_HEART)
		# 成功闪勿盖底栏（设计 y≥2124）
		at.y = minf(at.y, 2124.0 - ORIGIN.y - 40.0)
		_array_fx.visible = true
		_array_fx.position = at
		if _array_fx.is_node_ready():
			_array_fx.call("play_enhance_success", at)
		else:
			_array_fx.call_deferred("play_enhance_success", at)
	var kind := "enhance_max" if to_max else "enhance"
	action_requested.emit(kind, {"itemId": _enhance_selected_id})


func _array_hub_entry() -> void:
	var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
	var enabled := bool(ad.get("enabled", false))
	var cleared := bool(ad.get("clearedToday", false))
	var sub := "今日已接引" if cleared else ("转动阵图，接通灵脉" if enabled else "结界未开")
	_hotspot("Enter_array", HS_ARRAY, func() -> void: _enter_array(), "阵法\n%s" % sub, "o")


func _render_array_entry(card: Dictionary) -> void:
	var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
	var enabled := bool(ad.get("enabled", false)) if not card.is_empty() else bool(ad.get("enabled", false))
	if card.is_empty():
		card = {"subtitle": "灵脉接引" if enabled else "阵法结界未开", "claimable": 1 if enabled and not bool(ad.get("clearedToday", false)) else 0}
	# 入口按钮 + 美术（有 formation / bd_array_formation 则用）
	var tex: Texture2D = null
	if ArtLib.has_q("sprites/bd_array_formation.png"):
		tex = ArtLib.q("sprites/bd_array_formation")
	elif ResourceLoader.exists("res://assets/art/ui/formation.png"):
		tex = load("res://assets/art/ui/formation.png") as Texture2D
	if tex != null:
		var node := TextureRect.new()
		node.name = "Spot_array"
		node.mouse_filter = Control.MOUSE_FILTER_IGNORE
		node.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		node.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		var local := _design_rect(Rect2(HS_ARRAY.position.x + 40, HS_ARRAY.position.y + 10, HS_ARRAY.size.x - 80, HS_ARRAY.size.y - 70))
		node.position = local.position
		node.size = local.size
		node.texture = tex
		_stage.add_child(node)
	var btn := _hotspot("Enter_array", HS_ARRAY, func() -> void: _enter_facility("array"), "阵法", "o")
	if not enabled:
		btn.disabled = true
	_status_capsule(card, HS_ARRAY)


func _enter_array() -> void:
	var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
	if not bool(ad.get("enabled", false)):
		action_requested.emit("toast", {"text": "阵法结界未开"})
		return
	if bool(ad.get("clearedToday", false)):
		action_requested.emit("toast", {"text": "今日已接引 · 阵法经验 %d" % int(ad.get("arrayXp", 0))})
		return
	var puzzle: Dictionary = ad.get("puzzle", {}) if typeof(ad.get("puzzle", {})) == TYPE_DICTIONARY else {}
	var tiles: Array = puzzle.get("tiles", []) if typeof(puzzle.get("tiles", [])) == TYPE_ARRAY else []
	if puzzle.is_empty() or tiles.is_empty():
		# 诚实空态：不进假格子页
		action_requested.emit("toast", {"text": "灵脉未通，阵图尚未就绪"})
		return
	_array_rots.clear()
	_array_spin_count = 0
	for tile in tiles:
		if typeof(tile) != TYPE_DICTIONARY:
			continue
		var t := tile as Dictionary
		_array_rots["%d,%d" % [int(t.get("r", 0)), int(t.get("c", 0))]] = int(t.get("rot", 0))
	_mode = MODE_ARRAY
	_render()


func _render_array() -> void:
	_bg("dongfu_l0")
	_dim_mask("ArrayDim")
	# ③ 与庭院同一份 CaveView 快照，禁止本地 demo 另起账
	_render_resource_pills()
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	_chip("灵脉接引", Rect2(140, 250, 420, 88), "ArrayTitle")
	var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
	var puzzle: Dictionary = ad.get("puzzle", {}) if typeof(ad.get("puzzle", {})) == TYPE_DICTIONARY else {}
	var tiles: Array = puzzle.get("tiles", []) if typeof(puzzle.get("tiles", [])) == TYPE_ARRAY else []
	if puzzle.is_empty() or tiles.is_empty():
		_chip("阵图未就绪 · 请返回庭院", Rect2(140, 520, 800, 120), "ArrayEmpty")
		return
	_chip("点格顺时针旋 90° · 已旋 %d 次" % _array_spin_count, Rect2(140, 350, 800, 64), "ArrayHint")
	# 正式面板（非橙调试裸格）
	var board := PanelContainer.new()
	board.name = "ArrayBoard"
	board.mouse_filter = Control.MOUSE_FILTER_STOP
	var board_rect := _design_rect(Rect2(100, 440, 880, 780))
	board.position = board_rect.position
	board.size = board_rect.size
	var board_style := StyleBoxFlat.new()
	board_style.bg_color = Color(1.0, 0.973, 0.925, 0.94)
	board_style.border_color = UiTokens.Q_COCOA
	board_style.set_border_width_all(4)
	board_style.set_corner_radius_all(32)
	board.add_theme_stylebox_override("panel", board_style)
	_stage.add_child(board)
	var source: Dictionary = puzzle.get("source", {}) if typeof(puzzle.get("source", {})) == TYPE_DICTIONARY else {}
	var sink: Dictionary = puzzle.get("sink", {}) if typeof(puzzle.get("sink", {})) == TYPE_DICTIONARY else {}
	var grid_origin := Vector2(160, 480)
	var cell := 220
	for r in 3:
		for c in 3:
			var rect := Rect2(grid_origin.x + c * cell, grid_origin.y + r * cell, cell - 20, cell - 20)
			var key := "%d,%d" % [r, c]
			var label := ""
			var locked := false
			var kind := "ghost"
			if int(source.get("r", -1)) == r and int(source.get("c", -1)) == c:
				label = "灵泉\n%s" % str(source.get("open", ""))
				locked = true
			elif int(sink.get("r", -1)) == r and int(sink.get("c", -1)) == c:
				label = "阵眼\n%s" % str(sink.get("open", ""))
				locked = true
			else:
				var shape := _array_tile_shape(puzzle, r, c)
				if shape == "?" or not _array_rots.has(key):
					# 空位：诚实占位，不可点假格
					_chip("·", rect, "ArrayPad_%d_%d" % [r, c])
					continue
				var rot := int(_array_rots.get(key, 0))
				label = "%s\n%s" % [_array_shape_glyph(shape, rot), _array_shape_caption(shape, rot)]
				kind = "stone"
			var rr := r
			var cc := c
			if locked:
				var chip := _chip(label, rect, "ArrayCell_%d_%d" % [r, c])
				chip.add_theme_font_size_override("font_size", 30)
			else:
				var btn := _hotspot("ArrayCell_%d_%d" % [r, c], rect, func() -> void: _rotate_array_cell(rr, cc), label, kind)
				btn.add_theme_font_size_override("font_size", 28)
				var st := StyleBoxFlat.new()
				st.bg_color = Color(0.95, 0.82, 0.55, 0.95)
				st.border_color = UiTokens.Q_COCOA
				st.set_border_width_all(3)
				st.set_corner_radius_all(24)
				btn.add_theme_stylebox_override("normal", st)
				btn.add_theme_stylebox_override("pressed", st)
				btn.add_theme_stylebox_override("hover", st)
				btn.add_theme_color_override("font_color", UiTokens.TEXT)
	var settle_y := minf(1280.0, SAFE_BOTTOM - 140.0)
	var settle := _hotspot("ArraySettle", Rect2(240, settle_y, 600, 120), _submit_array, "收阵", "o")
	settle.disabled = false


func _array_tile_shape(puzzle: Dictionary, r: int, c: int) -> String:
	for tile in puzzle.get("tiles", []):
		if typeof(tile) != TYPE_DICTIONARY:
			continue
		var t := tile as Dictionary
		if int(t.get("r", -1)) == r and int(t.get("c", -1)) == c:
			return str(t.get("shape", "?"))
	return "?"


func _rotate_array_cell(r: int, c: int) -> void:
	var key := "%d,%d" % [r, c]
	if not _array_rots.has(key):
		return
	_array_rots[key] = (int(_array_rots[key]) + 1) % 4
	_array_spin_count += 1
	_render()


func _submit_array() -> void:
	var ad: Dictionary = _view.get("arrayDaily", {}) if typeof(_view.get("arrayDaily", {})) == TYPE_DICTIONARY else {}
	var puzzle: Dictionary = ad.get("puzzle", {}) if typeof(ad.get("puzzle", {})) == TYPE_DICTIONARY else {}
	if puzzle.is_empty():
		action_requested.emit("toast", {"text": "阵图有变，请重新打开洞府"})
		return
	var rots: Array = []
	for key in _array_rots.keys():
		var parts := str(key).split(",")
		rots.append({"r": int(parts[0]), "c": int(parts[1]), "rot": int(_array_rots[key])})
	action_requested.emit("dongfu_array_complete", {
		"puzzleId": str(puzzle.get("puzzleId", "")),
		"dayKey": str(ad.get("dayKey", "")),
		"rots": rots,
	})


# ───────── 傀儡产线 ─────────

func _render_puppet() -> void:
	_bg("dongfu_l0")
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	_chip("傀儡产线", Rect2(140, 250, 420, 88), "CaveTitle")
	var puppet: Dictionary = _view.get("puppet", {}) if typeof(_view.get("puppet", {})) == TYPE_DICTIONARY else {}
	var idle := int(puppet.get("idle", 0))
	var total := int(puppet.get("total", 0))
	_chip("闲置 %d / 共 %d" % [idle, total], Rect2(140, 360, 420, 64), "PuppetIdle")
	var hire := _hotspot("HirePuppet", HS_HIRE, func() -> void: action_requested.emit("puppet_hire", {}), "招人", "o")
	hire.disabled = not bool(puppet.get("canHire", false))
	if bool(puppet.get("meatStarved", false)):
		_chip("肉空：木草石已停产", Rect2(48, 450, 984, 64), "MeatStarveBanner")
	var lines: Array = puppet.get("lines", []) if typeof(puppet.get("lines", [])) == TYPE_ARRAY else []
	var names := {"meat": "养肉", "wood": "伐木", "herb": "割草", "stone": "采石"}
	var y := 540.0
	for i in range(mini(4, lines.size())):
		var row: Dictionary = lines[i] if typeof(lines[i]) == TYPE_DICTIONARY else {}
		var id := str(row.get("id", ""))
		var title := str(names.get(id, id))
		var stored := float(row.get("stored", 0))
		var cap := float(row.get("storageCap", 0))
		var workers := int(row.get("workers", 0))
		var net := float(row.get("netPerHour", 0))
		var stop := str(row.get("stoppedReason", ""))
		var stop_txt := ""
		if stop == "meat_empty":
			stop_txt = " ·肉空停"
		elif stop == "storage_full":
			stop_txt = " ·仓库已满，产出减少"
		# 各产线自有仓库：产出进仓库；满则减产；升级吃本线存量；不进背包、无收取。
		var info := "%s Lv%d  存量%.0f/%.0f  产出%+.1f/时%s  仆%d ·产出留在洞府仓库，不进背包" % [title, int(row.get("level", 1)), stored, cap, net, stop_txt, workers]
		_chip(info, Rect2(48, y, 700, 72), "LineInfo_%s" % id)
		var minus := _hotspot("PuppetMinus_%s" % id, Rect2(760, y, 100, 72), func() -> void: _puppet_shift(id, -1), "−", "ghost")
		minus.disabled = workers <= 0
		var plus := _hotspot("PuppetPlus_%s" % id, Rect2(880, y, 100, 72), func() -> void: _puppet_shift(id, 1), "+", "o")
		plus.disabled = idle <= 0
		y += 88.0
		var up := _hotspot("PuppetUp_%s" % id, Rect2(48, y, 300, 72), func() -> void: action_requested.emit("puppet_upgrade", {"line": id}), "升级", "o")
		up.disabled = not bool(row.get("canUpgrade", false))
		y += 96.0


func _puppet_shift(line_id: String, delta: int) -> void:
	var puppet: Dictionary = _view.get("puppet", {}) if typeof(_view.get("puppet", {})) == TYPE_DICTIONARY else {}
	var lines: Array = puppet.get("lines", []) if typeof(puppet.get("lines", [])) == TYPE_ARRAY else []
	var payload := {"meat": 0, "wood": 0, "herb": 0, "stone": 0}
	for row in lines:
		if typeof(row) != TYPE_DICTIONARY:
			continue
		var id := str((row as Dictionary).get("id", ""))
		var w := int((row as Dictionary).get("workers", 0))
		if id == line_id:
			w = maxi(0, w + delta)
		if payload.has(id):
			payload[id] = w
	action_requested.emit("puppet_assign", payload)


# ───────── 炼器 ─────────

func _render_forge() -> void:
	_bg("dongfu_enhance_l1")
	_hotspot("BackButton", HS_BACK, _on_back, "←", "ghost")
	_chip("炼器 · 图纸造装", Rect2(140, 250, 560, 88), "CaveTitle")
	_chip("强化请走行囊；此处只造装", Rect2(140, 350, 700, 56), "ForgeNote")
	var forge: Dictionary = _view.get("forge", {}) if typeof(_view.get("forge", {})) == TYPE_DICTIONARY else {}
	var jobs: Array = forge.get("jobs", []) if typeof(forge.get("jobs", [])) == TYPE_ARRAY else []
	if jobs.size() > 0:
		var job: Dictionary = jobs[0] if typeof(jobs[0]) == TYPE_DICTIONARY else {}
		var st := str(job.get("status", ""))
		_chip(str(job.get("line", st)), Rect2(48, 430, 700, 72), "ForgeJob")
		if st == "ready":
			_hotspot("ForgeClaim", Rect2(780, 430, 250, 72), func() -> void: action_requested.emit("forge_claim", {"jobId": str(job.get("id", ""))}), "领取", "o")
	else:
		_chip("炉空闲 · 选图纸后开炼", Rect2(48, 430, 700, 72), "ForgeIdle")
	var bps: Array = forge.get("blueprints", []) if typeof(forge.get("blueprints", [])) == TYPE_ARRAY else []
	var y := 530.0
	for i in range(mini(3, bps.size())):
		var bp: Dictionary = bps[i] if typeof(bps[i]) == TYPE_DICTIONARY else {}
		var slug := str(bp.get("blueprintSlug", ""))
		var selected := _forge_blueprint == slug
		var label := "%s%s\n%s" % [str(bp.get("displayName", slug)), " ·已选" if selected else "", str(bp.get("costLine", ""))]
		var btn := _hotspot("ForgeBp_%d" % i, Rect2(48, y, 700, 120), func() -> void: _select_forge_bp(slug), label, "o" if selected else "ghost")
		btn.disabled = false
		var start := _hotspot("ForgeStart_%d" % i, Rect2(780, y + 20, 250, 80), func() -> void: _start_forge(slug), "开炼", "o")
		start.disabled = not bool(bp.get("canCraft", false)) or jobs.size() > 0
		y += 140.0
	_chip("下方材料仅展示库存 · 开炼扣行囊", Rect2(48, 1580, 984, 56), "ForgeMatHint")
	var mats: Array = _view.get("forgeMaterials", [])
	for i in range(HS_MAT_BAR.size()):
		var rect: Rect2 = HS_MAT_BAR[i]
		var mat: Dictionary = mats[i] if i < mats.size() and typeof(mats[i]) == TYPE_DICTIONARY else {}
		var label := "—"
		if not mat.is_empty():
			label = "%s\n×%d" % [str(mat.get("name", "")), int(mat.get("have", 0))]
		var b := _hotspot("ForgeMat_%d" % i, rect, func() -> void: _tap_forge_mat(mat), label, "ghost")
		b.disabled = mat.is_empty() or int(mat.get("have", 0)) <= 0


func _select_forge_bp(slug: String) -> void:
	_forge_blueprint = slug
	_render()


func _start_forge(slug: String) -> void:
	if slug.is_empty():
		slug = _forge_blueprint
	if slug.is_empty():
		action_requested.emit("toast", {"text": "请先选图纸"})
		return
	action_requested.emit("forge_start", {"blueprintSlug": slug})


func _tap_forge_mat(mat: Dictionary) -> void:
	if mat.is_empty():
		return
	# 本页点选：提示已对照图纸成本；真正扣除在开炼。
	action_requested.emit("toast", {"text": "材料 %s ×%d（开炼时按图纸扣除）" % [str(mat.get("name", "")), int(mat.get("have", 0))]})


func _alchemy_put_material(mat: Dictionary) -> void:
	if mat.is_empty() or int(mat.get("have", 0)) <= 0:
		action_requested.emit("toast", {"text": "材料不足"})
		return
	if _alchemy_slots.size() < 3:
		_alchemy_slots = [{}, {}, {}]
	var slug := str(mat.get("itemSlug", ""))
	for i in range(_alchemy_slots.size()):
		var cell: Variant = _alchemy_slots[i]
		if typeof(cell) != TYPE_DICTIONARY or str((cell as Dictionary).get("itemSlug", "")).is_empty():
			_alchemy_slots[i] = {"itemSlug": slug, "count": 1}
			_render()
			return
		if str((cell as Dictionary).get("itemSlug", "")) == slug:
			(cell as Dictionary)["count"] = int((cell as Dictionary).get("count", 1)) + 1
			_alchemy_slots[i] = cell
			_render()
			return
	action_requested.emit("toast", {"text": "三槽已满，先清空或试炼"})


func _alchemy_clear_slots() -> void:
	_alchemy_slots = [{}, {}, {}]
	_render()


func _alchemy_trial_emit() -> void:
	var materials: Array = []
	for cell in _alchemy_slots:
		if typeof(cell) != TYPE_DICTIONARY:
			continue
		var slug := str((cell as Dictionary).get("itemSlug", ""))
		var count := int((cell as Dictionary).get("count", 0))
		if slug.is_empty() or count <= 0:
			continue
		materials.append({"itemSlug": slug, "count": count})
	if materials.is_empty():
		action_requested.emit("toast", {"text": "点下方材料放入三槽后再试炼"})
		return
	action_requested.emit("alchemy_trial", {"materials": materials, "buyExtra": false})


func _alchemy_repeat_emit() -> void:
	var recipes: Array = _view.get("recipes", [])
	var target := _alchemy_last_recipe
	if target.is_empty():
		for row in recipes:
			if typeof(row) != TYPE_DICTIONARY:
				continue
			var r := row as Dictionary
			if bool(r.get("locked", false)):
				continue
			if bool(r.get("canStart", true)):
				target = str(r.get("recipeSlug", ""))
				break
	if target.is_empty():
		action_requested.emit("toast", {"text": "没有可复炼的已知丹方"})
		return
	action_requested.emit("alchemy_start", {"recipeSlug": target})

