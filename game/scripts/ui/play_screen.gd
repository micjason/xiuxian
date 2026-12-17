extends Control
## 游戏主界面外壳（Q 版）：背景、顶部栏（头像/境界/战力/货币/修为）、底部五格（修炼 / 历练 /【突破】/ 洞府 / 背包）、
## 页面、通用弹层、离线收益弹窗、突破成功弹窗、登录层。
## 底栏正中的「突破」大圆钮打开境界突破弹窗（居中弹出，盖在当前页上）；底栏「洞府」进洞府总览；
## 修炼页右侧「功法」入口进功法页。历练页「挑战」→ 首领战界面。功法 / 首领战不占页签，分别高亮「修炼」「历练」。
## 界面全部由代码搭建，美术来自 ArtLib（res://assets/art/）；main.tscn 里的旧节点保留但隐藏
## （场景测试按名字检查它们），数据和操作由这里统一处理：真实模式走 PlayerApi，演示模式走 UiMock。
## 前台心跳：定时拉 /me/state（服务器据此判在线、结算击杀与掉落）；应用切到后台就停，回前台立刻补一次。

const PAGE_CULTIVATE := "cultivate"
const PAGE_ADVENTURE := "adventure"
const PAGE_BATTLE := "battle"
const PAGE_BREAKTHROUGH := "breakthrough"
const PAGE_BAG := "bag"
const PAGE_SKILL := "skill"
const PAGE_CAVE := "cave"
const PAGE_FOG := "fog"
const PAGE_FOG_BATTLE := "fog_battle"

## 页面 → 背景画。
const PAGE_BACKGROUNDS := {
	PAGE_CULTIVATE: "home",
	PAGE_ADVENTURE: "stage_2",
	PAGE_BATTLE: "battle",
	PAGE_BREAKTHROUGH: "breakthrough",
	PAGE_BAG: "",
	PAGE_SKILL: "",
	PAGE_CAVE: "",
	PAGE_FOG: "",
	PAGE_FOG_BATTLE: "battle",
}
## 不在页签里的页面 → 高亮哪个页签。
const TAB_OF := {PAGE_BATTLE: PAGE_ADVENTURE, PAGE_SKILL: PAGE_CULTIVATE, PAGE_FOG_BATTLE: PAGE_FOG, PAGE_FOG: PAGE_CAVE}
## 顶栏第二行（修为条）只在这些页显示（设计稿：修炼、功法）。
const PAGES_WITH_CULTIVATION := [PAGE_CULTIVATE, PAGE_SKILL]
## 心跳：服务器 onlineGapSeconds（默认 15 秒）内有请求才算在线，所以间隔要比它短。
const HEARTBEAT_MARGIN := 3.0
const HEARTBEAT_DEFAULT := 12.0

## 运行时主题由 MainTheme.make() 导出（scripts/dev/export_theme.gd），改令牌或美术后需重新导出。
const APP_THEME: Theme = preload("res://resources/theme/xiuxian_theme.tres")
const ITEM_POPUP_SCENE: PackedScene = preload("res://scenes/ui/item_detail_popup.tscn")

## 绘制层级：动画场景里的部件自带 z_index（主角最高 20、飘字 50、掉落 40），会盖过后面添加的普通控件，
## 所以外壳各层显式抬高：顶 / 底栏 < 特效层 < 突破弹窗 < 登录页 < 其它弹窗 < 提示条。点击顺序仍按节点顺序（和层级一致）。
const Z_BARS := 30
const Z_FX := 60
const Z_BREAK := 100
const Z_LOGIN := 150  # 登录页盖住整个主界面（顶/底栏、主角），更新弹窗和提示条仍在它上面
const Z_POPUP := 200
const Z_TOAST := 300

var _state: Dictionary = {}
var _content: Dictionary = {}
var _login: PlayerLogin
var _timer: Timer
var _selected_stage := ""
var _selected_realm := ""
var _busy := false
var _navigation_epoch := 0
var _fog_open_epoch := 0
var _page := PAGE_CULTIVATE
var _mock := false
var _flags: ItemFlags
var _popup: GamePopup
var _item_popup: ItemDetailPopup
var _backdrop: Backdrop
var _top_bar: TopBar
var _tab_bar: TabBarView
var _toast: Toast
var _fx_layer: Control
## 突破充能动画（breakthrough_fx 的 charge）的长度。
const CHARGE_SECONDS := 2.0
var _page_host: MarginContainer
var _home_page: HomePage
var _stage_page: StagePage
var _battle_page: TimelineBattlePage
var _breakthrough_page: BreakthroughPage
## 突破弹窗层（全屏遮罩 + 居中弹窗，盖在当前页上面、顶栏和底栏下面也遮住）。
var _break_layer: Control
var _break_open := false
var _break_gen := 0
var _page_before_break := PAGE_CULTIVATE
var _bag_page: BagPage
var _skill_page: SkillPage
var _fog_page
var _combat_recovery_checked := false
var _cave_page: CavePage
const MAIL_BOX := preload("res://scripts/ui/mail_box.gd")
const QUIZ_PAGE := preload("res://scripts/ui/pages/quiz_page.gd")
const BEAST_PAGE := preload("res://scripts/ui/pages/beast_page.gd")
const TOWER_PAGE := preload("res://scripts/ui/pages/tower_page.gd")
const ROAD_PAGE := preload("res://scripts/ui/pages/acquaintance_page.gd")
var _offline_popup: OfflinePopup
var _mail_box
var _quiz_page
var _beast_page
var _tower_page
var _road_page
var _success_popup: BreakthroughSuccess
var _pages: Dictionary = {}
var _mock_tag: Label
var _offline_shown_id := ""
var _heartbeats := 0
var _last_inset := Vector4(-1, -1, -1, -1)
var _last_view := Vector2.ZERO
var _layout_stamp := ""
var _dot_bag_sig := 0
var _dot_bag_on := false
var _dot_bag_full := false
var _update_service: UpdateService
var _update_prompt: UpdatePrompt
## 后台公告：心跳 /me/state.notices → 排队，一次弹一条（不打断战斗、突破和其他弹窗）。
var _notices := NoticeQueue.new()
var _announcement: AnnouncementPrompt
## 设置面板（点左上角头像）。_session 每次退出登录 +1：退出前发出去、退出后才回来的心跳结果直接丢掉。
var _settings: SettingsView
## 分解弹窗（第五批 SPEC_Q §17.2）：背包「分解」和历练页「行囊已满 · 去分解」都打开它。
var _salvage: SalvageDialog
var _session := 0
var _manual_update_check := false
## 最近一次更新检查结果（设置弹窗版本号旁显示）："latest" / "new" / ""（还没查过或失败）。
var _update_state := ""
var _latest_version := ""
## 更新门控（成鹏）：有更新 → 先弹更新、本次不弹离线收益；点「更新」→ 收益下次再弹；点「稍后」/关更新 → 再弹收益。
var _update_gate_pending := false
var _update_prompt_showing := false
var _defer_offline_for_update := false
var _account: Dictionary = {}
var _guide: GuideOverlay
var _guide_busy := false
var _guide_pending := {}
var _guide_auto_key := ""


func _ready() -> void:
	theme = APP_THEME
	_mock = UiMock.enabled()
	LocalSettings.apply_audio()
	_hide_legacy_nodes()
	ScrollKit.install(self)  # v14：所有滚动区域隐藏滚动条 + 手指拖动 / 惯性（含之后新建的弹窗列表）
	_build_shell()
	get_viewport().size_changed.connect(_apply_layout)
	_show_page(PAGE_CULTIVATE)
	_login = PlayerLogin.new()
	_login.logged_in.connect(_on_logged_in)
	_login.z_index = Z_LOGIN
	add_child(_login)
	_setup_update_check()
	_timer = Timer.new()
	_timer.wait_time = HEARTBEAT_DEFAULT
	_timer.timeout.connect(_refresh_state)
	add_child(_timer)
	if _mock:
		var wanted := OS.get_environment("XIUXIAN_MOCK_SCENARIO")
		if not wanted.is_empty():
			ProtoMock.scenario = wanted
		_login.hide()
		_content = ProtoMock.content() if ProtoMock.available() else UiMock.content()
		Catalog.apply(_content)
		_state = ProtoMock.state() if ProtoMock.available() else UiMock.state()
		_timer.wait_time = heartbeat_seconds(_state)
		_timer.start()
		_render()
		_maybe_show_offline()
		_sync_notices(_state.get("notices", []))
	elif PlayerApi.token().is_empty():
		_login.show()
		_set_status("请先登录。")
	else:
		_login.hide()
		_timer.start()
		_refresh_state()


## 客户端更新：启动时（登录页或已登录都一样）静默检查 <服务器地址>/download/latest.json，
## 有更高 versionCode 就弹「发现新版本」。演示模式不连服务器，除非 XIUXIAN_UPDATE_CHECK=1。
func _setup_update_check() -> void:
	_update_service = get_node_or_null("UpdateService") as UpdateService
	if _update_service == null:
		_update_service = UpdateService.new()
		_update_service.name = "UpdateService"
		add_child(_update_service)
	_update_prompt = UpdatePrompt.new(_popup, _update_service)
	_update_prompt.accepted.connect(_on_update_accepted)
	_update_service.update_available.connect(func(info: Dictionary) -> void:
		_manual_update_check = false
		_update_gate_pending = false
		_update_state = "new"
		_latest_version = str(info.get("version", ""))
		if _settings != null and _settings.visible:
			_settings.show_new_version(str(info.get("version", "")))
			_settings.close()  # 更新弹窗和设置同层，先收起设置
		# 若离线已抢先弹出：先收起（未 ack），等用户取消更新后再弹；选更新则本会话不再弹。
		if _offline_popup != null and _offline_popup.visible:
			_offline_shown_id = ""
			_offline_popup.visible = false
		_update_prompt_showing = true
		_update_prompt.show_update(info, _update_service.get_current_version()))
	# 设置页「检查更新」：没有新版本 / 失败时给个提示（启动时的静默检查不提示）。
	_update_service.no_update.connect(func(version: String) -> void:
		_update_state = "latest"
		_update_gate_pending = false
		if _manual_update_check:
			_manual_update_check = false
			_settings.show_latest()
			_toast.say("已是最新版本")
		_maybe_show_offline.call_deferred())
	_update_service.failed.connect(func(message: String) -> void:
		_update_gate_pending = false
		if _manual_update_check:
			_manual_update_check = false
			_settings.set_checking(false)
			_toast.say(message, false)
		_maybe_show_offline.call_deferred())
	_check_update()


func _check_update() -> void:
	if OS.get_environment("XIUXIAN_UPDATE_CHECK") == "0":
		return
	if _mock and OS.get_environment("XIUXIAN_UPDATE_CHECK") != "1":
		return
	if _popup.visible:
		return
	# 静默检查进行中：先挡住离线收益，等有结果再决定弹不弹。
	_update_gate_pending = true
	_update_service.check_for_update(true)


## 用户点了「更新」：本会话不再弹离线收益（报告未 ack，下次启动再弹）。
func _on_update_accepted() -> void:
	_defer_offline_for_update = true


## 应用切到后台：停心跳（服务器会把这段算离线）；回到前台：马上补一次心跳再恢复定时。
func _notification(what: int) -> void:
	if _timer == null or _mock:
		return
	if what == NOTIFICATION_APPLICATION_PAUSED:
		_timer.stop()
	elif what == NOTIFICATION_APPLICATION_RESUMED:
		_check_update()
		if not PlayerApi.token().is_empty():
			_timer.start()
			_refresh_state()


## 心跳间隔：服务器的在线判定窗口减去余量，夹在 1..15 秒（读不到就用默认 12 秒）。
static func heartbeat_seconds(state: Dictionary) -> float:
	var wave: Variant = state.get("wave", null)
	if typeof(wave) != TYPE_DICTIONARY or (wave as Dictionary).get("onlineGapSeconds", null) == null:
		return HEARTBEAT_DEFAULT
	return clampf(float((wave as Dictionary).get("onlineGapSeconds", 15)) - HEARTBEAT_MARGIN, 1.0, 15.0)


func heartbeat_count() -> int:
	return _heartbeats


## main.tscn 是旧版界面。节点保留（场景测试检查它们），但全部隐藏，界面由下面的组件接管。
func _hide_legacy_nodes() -> void:
	for child in get_children():
		if child is CanvasItem:
			(child as CanvasItem).visible = false
			if child is Control:
				(child as Control).mouse_filter = Control.MOUSE_FILTER_IGNORE


func _build_shell() -> void:
	_flags = ItemFlags.at("user://item_flags_mock.json" if _mock else "user://item_flags.json")
	if _mock:
		DirAccess.remove_absolute(ProjectSettings.globalize_path("user://item_flags_mock.json"))
		_flags = ItemFlags.at("user://item_flags_mock.json")
	_backdrop = Backdrop.new()
	add_child(_backdrop)
	_page_host = MarginContainer.new()
	_page_host.set_anchors_preset(Control.PRESET_FULL_RECT)
	_page_host.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_page_host)
	_popup = GamePopup.new()
	_home_page = HomePage.new()
	_home_page.breakthrough_requested.connect(_open_breakthrough)
	_home_page.adventure_requested.connect(func() -> void: _show_page(PAGE_ADVENTURE))
	_home_page.page_requested.connect(_on_page_requested)
	_home_page.offline_requested.connect(_reopen_offline)
	_home_page.quiz_requested.connect(func() -> void: await _open_quiz())
	_home_page.road_requested.connect(func() -> void: await _open_road())
	_stage_page = StagePage.new()
	_stage_page.stage_selected.connect(_select_stage)
	_stage_page.challenge_requested.connect(_open_battle)
	_stage_page.fog_requested.connect(func() -> void: await _open_fog())
	_stage_page.tower_requested.connect(func() -> void: await _open_tower())
	_stage_page.road_requested.connect(func() -> void: await _open_road())
	_stage_page.idle_stage_requested.connect(_on_idle_stage)
	_stage_page.back_requested.connect(func() -> void: _show_page(PAGE_CULTIVATE))
	_stage_page.salvage_requested.connect(open_salvage)
	_battle_page = TimelineBattlePage.new()
	_battle_page.start_requested.connect(_on_timeline_start)
	_battle_page.settle_requested.connect(_on_timeline_settle)
	_battle_page.back_requested.connect(_leave_timeline_battle)
	_battle_page.retry_requested.connect(_retry_timeline_battle)
	_battle_page.retreat_requested.connect(_on_battle_retreat)
	_battle_page.powerup_requested.connect(_on_battle_powerup)
	_breakthrough_page = BreakthroughPage.new()
	_breakthrough_page.start_requested.connect(_on_breakthrough)
	_breakthrough_page.close_requested.connect(_close_breakthrough)
	_breakthrough_page.goto_stage_requested.connect(func(slug: String) -> void:
		_close_breakthrough()
		_select_stage(slug)
		_show_page(PAGE_ADVENTURE))
	_bag_page = BagPage.new()
	_bag_page.popup = _popup
	_bag_page.action_requested.connect(_on_page_action)
	_skill_page = SkillPage.new()
	_skill_page.action_requested.connect(_on_skill_action)
	_cave_page = CavePage.new()
	_cave_page.fog_requested.connect(func() -> void: await _open_fog())
	_cave_page.beast_requested.connect(func() -> void: await _open_beast())
	_cave_page.back_requested.connect(func() -> void: _show_page(PAGE_CULTIVATE))
	_cave_page.action_requested.connect(_on_dongfu_action)
	_cave_page.enhance_entry_requested.connect(open_enhance_entry)
	_fog_page = FogMapPage.new()
	_fog_page.loot_received.connect(_refresh_state_soft)
	_fog_page.back_requested.connect(func() -> void: _show_page(PAGE_CAVE))
	_fog_page.toast_requested.connect(func(text: String, ok: bool) -> void:
		if ok:
			_toast.say(text, true)
		else:
			_toast.say_neutral(text))
	_fog_page.battle_requested.connect(_on_fog_battle)
	_pages = {PAGE_CULTIVATE: _home_page, PAGE_ADVENTURE: _stage_page, PAGE_BATTLE: _battle_page, PAGE_BREAKTHROUGH: _breakthrough_page, PAGE_BAG: _bag_page, PAGE_SKILL: _skill_page, PAGE_CAVE: _cave_page, PAGE_FOG: _fog_page}
	for key in _pages:
		(_pages[key] as Control).visible = false
		if key != PAGE_BREAKTHROUGH:
			_page_host.add_child(_pages[key])
	_top_bar = TopBar.new()
	_top_bar.settings_pressed.connect(open_settings)
	_top_bar.z_index = Z_BARS
	add_child(_top_bar)
	_tab_bar = TabBarView.new()
	_tab_bar.set_tabs([
		{"id": PAGE_CULTIVATE, "name": "修炼", "icon": "tab_cultivate"},
		{"id": PAGE_ADVENTURE, "name": "历练", "icon": "tab_adventure"},
		{"id": PAGE_BREAKTHROUGH, "name": "突破", "center": true},
		{"id": PAGE_CAVE, "name": "洞府", "icon": "tab_cave"},
		{"id": PAGE_BAG, "name": "背包", "icon": "tab_bag"},
	] as Array[Dictionary], PAGE_CULTIVATE)
	_tab_bar.page_selected.connect(_show_page)
	_tab_bar.center_pressed.connect(_on_center_pressed)
	_top_bar.breakthrough_pressed.connect(_on_center_pressed)
	_tab_bar.z_index = Z_BARS
	add_child(_tab_bar)
	_guide = GuideOverlay.new()
	_guide.z_index = Z_BARS + 1
	_guide.requested.connect(_request_guide)
	add_child(_guide)
	# 特效层（掉落物飞进背包等跨页面的动画）：在页面和底栏之上、弹窗之下，不拦截点击。
	_fx_layer = Control.new()
	_fx_layer.name = "FxLayer"
	_fx_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	_fx_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_fx_layer.z_index = Z_FX
	add_child(_fx_layer)
	_break_layer = Control.new()
	_break_layer.name = "BreakthroughLayer"
	_break_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	_break_layer.visible = false
	var dim := ColorRect.new()
	dim.name = "Dimmer"
	# 有动画外壳时遮罩由弹窗自己画（淡入淡出），这一层只接「点空白处关闭」
	dim.color = Color(0, 0, 0, 0) if _breakthrough_page.has_popup_fx() else Color(0, 0, 0, 0.55)
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.gui_input.connect(func(event: InputEvent) -> void:
		if event is InputEventMouseButton and (event as InputEventMouseButton).pressed and not _busy:
			_close_breakthrough())
	_break_layer.add_child(dim)
	_break_layer.add_child(_breakthrough_page)
	_break_layer.z_index = Z_BREAK
	add_child(_break_layer)
	_toast = Toast.new()
	_toast.z_index = Z_TOAST
	add_child(_toast)
	if _mock:
		_mock_tag = Label.new()
		_mock_tag.text = "演示"
		_mock_tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_mock_tag.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		_mock_tag.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_mock_tag.add_theme_font_size_override("font_size", UiTokens.FS_MICRO)
		_mock_tag.add_theme_color_override("font_color", UiTokens.WARNING)
		_mock_tag.add_theme_stylebox_override("normal", KitStyle.box(Color(0.1, 0.07, 0.02, 0.85), UiTokens.WARNING, 2, UiTokens.R_SM, 6))
		_mock_tag.tooltip_text = "演示数据：不连服务器，操作只在本机内存里生效"
		_mock_tag.z_index = Z_TOAST
		add_child(_mock_tag)
	_popup.z_index = Z_POPUP
	add_child(_popup)
	# 物品详情（Q 版设计稿 q_popup_*，可换皮的独立场景）；在通用弹层之后加，二次确认等仍可盖在它上面（它会先关）。
	_item_popup = (ITEM_POPUP_SCENE.instantiate() as ItemDetailPopup)
	_item_popup.z_index = Z_POPUP
	add_child(_item_popup)
	_bag_page.detail_popup = _item_popup
	_offline_popup = OfflinePopup.new()
	_offline_popup.acknowledged.connect(_on_offline_ack)
	_offline_popup.dismissed.connect(_on_offline_dismissed)
	_offline_popup.z_index = Z_POPUP
	add_child(_offline_popup)
	_success_popup = BreakthroughSuccess.new()
	_success_popup.closed.connect(func() -> void:
		_close_breakthrough()
		_show_page(PAGE_CULTIVATE))
	_success_popup.z_index = Z_POPUP
	add_child(_success_popup)
	_mail_box = MAIL_BOX.new()
	_mail_box.z_index = Z_POPUP
	_mail_box.player_state.connect(_on_mail_state)
	_mail_box.mail_counts.connect(_on_mail_counts)
	_mail_box.toast_line.connect(func(text: String) -> void: _toast.say(text))
	add_child(_mail_box)
	_top_bar.mail_pressed.connect(_open_mail)
	_quiz_page = QUIZ_PAGE.new()
	_quiz_page.z_index = Z_POPUP
	_quiz_page.visible = false
	_quiz_page.closed.connect(func() -> void: _quiz_page.visible = false)
	_quiz_page.start_requested.connect(func() -> void: await _quiz_post("/api/v1/me/quiz/start", {}))
	_quiz_page.answer_requested.connect(func(choice: int) -> void: await _quiz_post("/api/v1/me/quiz/answer", {"choice": choice}))
	_quiz_page.timeout_requested.connect(func() -> void: await _quiz_post("/api/v1/me/quiz/answer", {"timeout": true}))
	add_child(_quiz_page)
	_beast_page = BEAST_PAGE.new()
	_beast_page.z_index = Z_POPUP
	_beast_page.visible = false
	_beast_page.closed.connect(func() -> void: _beast_page.visible = false)
	_beast_page.act_requested.connect(func(path: String, body: Dictionary) -> void: await _beast_post(path, body))
	add_child(_beast_page)
	_tower_page = TOWER_PAGE.new()
	_tower_page.z_index = Z_POPUP
	_tower_page.visible = false
	_tower_page.closed.connect(func() -> void: _tower_page.visible = false)
	_tower_page.act_requested.connect(func(path: String, body: Dictionary) -> void: await _tower_post(path, body))
	add_child(_tower_page)
	_road_page = ROAD_PAGE.new()
	_road_page.z_index = Z_POPUP
	_road_page.visible = false
	_road_page.closed.connect(func() -> void: _road_page.visible = false)
	_road_page.act_requested.connect(func(kind: String, extra: Dictionary) -> void:
		var body := extra.duplicate()
		body["kind"] = kind
		await _road_post(body))
	add_child(_road_page)
	_settings = SettingsView.new()
	_settings.z_index = Z_POPUP
	_settings.logout_confirmed.connect(logout)
	_settings.check_update_requested.connect(_on_manual_update_check)
	_settings.locked_pressed.connect(func(feature: String) -> void: _toast.say_locked(feature, true))
	# 致谢与版本叠在设置上面（通用弹层 open 时会 move_to_front），关掉回到设置
	_settings.credits_requested.connect(func() -> void: CreditsView.show_credits(_popup))
	_settings.closed.connect(func() -> void:
		_tab_bar.visible = _page != PAGE_BATTLE
		_maybe_show_notice.call_deferred()
		_sync_guide.call_deferred())
	_settings.auto_decompose_changed.connect(_on_auto_decompose_changed)
	_settings.replay_guide_requested.connect(_on_replay_guide)
	add_child(_settings)
	_salvage = SalvageDialog.new()
	_salvage.z_index = Z_POPUP
	_salvage.decompose_requested.connect(_on_salvage_decompose)
	_salvage.toast_requested.connect(func(text: String, good: bool) -> void: _toast.say(text, good) if good else _toast.say_neutral(text))
	add_child(_salvage)
	_announcement = AnnouncementPrompt.new(_popup)
	_announcement.acknowledged.connect(_on_notice_ack)
	_popup.closed.connect(func() -> void:
		if _update_prompt_showing:
			_update_prompt_showing = false
			# 「稍后」/点遮罩关掉更新 → 再弹离线收益；点了「更新」则本会话不弹。
			if not _defer_offline_for_update:
				_maybe_show_offline.call_deferred()
		_maybe_show_notice.call_deferred())
	_apply_layout()


## 按安全区排布顶部栏、内容区和底部页签。桌面上安全区为 0。
func _apply_layout() -> void:
	var inset := UiSafeArea.current(get_viewport())
	var view := get_viewport_rect().size
	var height := _top_bar.content_height() if _top_bar != null else 0.0
	var stamp := "%s|%s|%s|%s" % [inset, view, _page, height]
	if stamp == _layout_stamp:
		return
	_layout_stamp = stamp
	if OS.is_debug_build() and (inset != _last_inset or view != _last_view):
		_last_inset = inset
		_last_view = view
		print("[layout] 视口 %s  窗口 %s  安全区(左,上,右,下) %s" % [_last_view, DisplayServer.window_get_size(), inset])
	else:
		_last_inset = inset
		_last_view = view
	_top_bar.apply_safe_area(inset)
	_tab_bar.apply_safe_area(inset)
	_page_host.offset_left = float(UiTokens.PAGE_MARGIN) + inset.x
	_page_host.offset_right = -(float(UiTokens.PAGE_MARGIN) + inset.z)
	var standalone_battle := _page == PAGE_BATTLE
	_page_host.offset_top = inset.y + 32.0 if standalone_battle else inset.y + _top_bar.content_height() + float(UiTokens.SP_1)
	_page_host.offset_bottom = -(inset.w + 32.0) if standalone_battle else -(float(TabBarView.HEIGHT) + TabBarView.bottom_pad(inset) + float(UiTokens.SP_2))

	_toast.place_top(float(UiTokens.PAGE_MARGIN) + inset.x, inset.y + _top_bar.content_height() + float(UiTokens.SP_2), float(UiTokens.PAGE_MARGIN) + inset.z, 110.0)
	_breakthrough_page.apply_safe_area(inset)
	_offline_popup.apply_safe_area(inset)
	if _settings != null:
		_settings.apply_safe_area(inset)
	if _salvage != null:
		_salvage.apply_safe_area(inset)
	if _item_popup != null:
		_item_popup.set_safe_top(inset.y)
	if _mock_tag != null:
		_mock_tag.set_anchors_preset(Control.PRESET_TOP_LEFT)
		_mock_tag.offset_left = float(UiTokens.PAGE_MARGIN) + inset.x
		_mock_tag.offset_right = _mock_tag.offset_left + 88.0
		_mock_tag.offset_top = inset.y + 2.0
		_mock_tag.offset_bottom = _mock_tag.offset_top + 46.0


func _show_page(page: String) -> void:
	if page == PAGE_BREAKTHROUGH:
		_open_breakthrough()
		return
	if _page == PAGE_BATTLE and page != PAGE_BATTLE and _battle_page.is_running():
		_toast.say("战斗进行中，打完再离开", false)
		return
	if _break_open:
		_close_breakthrough()
	_navigation_epoch += 1
	if _page == PAGE_FOG and page != PAGE_FOG and _fog_page != null:
		_fog_page.stop_route()
	_page = page
	for key in _pages:
		if key != PAGE_BREAKTHROUGH:
			(_pages[key] as Control).visible = key == page
	_tab_bar.select(str(TAB_OF.get(page, page)))
	_tab_bar.set_center_visible(page != PAGE_BATTLE)
	_tab_bar.visible = page != PAGE_BATTLE
	_top_bar.visible = page != PAGE_BATTLE
	_backdrop.show_background(_page_background(page))
	_top_bar.set_cultivation_visible(page in PAGES_WITH_CULTIVATION)
	_apply_layout()
	var page_node := _pages[page] as Control
	_backdrop.set_sheet_anchor(page_node.call("sheet_anchor") if page_node.has_method("sheet_anchor") else null, float(page_node.call("sheet_pad")) if page_node.has_method("sheet_pad") else 52.0)
	if page == PAGE_BAG:
		_bag_page.bind(_state, _content, _flags)
		_bag_page.mark_visible_seen()
		_update_dots()
	_sync_guide()
	_bind_open_page()


func _on_logged_in() -> void:
	_login.hide()
	_set_status("")
	_account = PlayerApi.account()
	_combat_recovery_checked = false
	_timer.start()
	_refresh_state()


# ───────── 设置 / 退出登录 ─────────

## 点左上角头像：打开设置面板（账号、声音、版本、退出登录）。
func open_settings() -> void:
	_settings.open(settings_info())
	_tab_bar.visible = false
	if not _mock and not PlayerApi.token().is_empty():
		_load_account()


## 设置面板显示的账号信息：服务器 /me/account 拿到的优先，其次登录时本机记下的。
func settings_info() -> Dictionary:
	var account := _account if not _account.is_empty() else PlayerApi.account()
	var qualities: Array = _state.get("autoDecomposeQualities", ["white", "green", "blue"]) if typeof(_state.get("autoDecomposeQualities", null)) == TYPE_ARRAY else ["white", "green", "blue"]
	return {
		"username": "演示账号" if _mock else account.get("username", ""),
		"playerId": account.get("playerId", ""),
		"realm": _realm_name(str(_state.get("realmSlug", ""))),
		"version": _update_service.get_current_version() if _update_service != null else str(ProjectSettings.get_setting("application/config/version", "")),
		"versionCode": _update_service.get_version_code() if _update_service != null else 0,
		"updateState": "latest" if _mock and _update_state.is_empty() else _update_state,
		"latestVersion": _latest_version,
		"server": "演示数据" if _mock else ServerAddress.current().trim_prefix("http://").trim_prefix("https://"),
		"appearance": _state.get("appearance", null),
		"autoDecomposeQualities": qualities,
	}


func _load_account() -> void:
	var session := _session
	var result := await PlayerApi.fetch_account()
	if session != _session or int(result.get("code", 0)) != 200:
		return
	var fresh := {"username": str(result.get("username", "")), "playerId": str(result.get("playerId", ""))}
	if fresh == _account:
		return
	_account = fresh
	PlayerApi.save_account(fresh.username, fresh.playerId)
	# 设置弹窗还开着（没在二次确认）就刷新一下账号行
	if _settings.visible and not _settings.is_confirming():
		_settings.open(settings_info())


func _on_auto_decompose_changed(qualities: Array) -> void:
	var result := await _post("/api/v1/me/auto-decompose", {"qualities": qualities})
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		if _settings.visible:
			_settings.open(settings_info())
		return
	_apply_action_state(result if result.has("state") else {"state": result})
	_toast.say("已保存自动分解设置", true)


func _on_manual_update_check() -> void:
	if _update_service == null:
		return
	_manual_update_check = true
	_settings.set_checking(true)
	_update_service.check_for_update(false)


## 首局引导。卡片不盖住战斗和弹窗。走到对应页面时向服务器确认当前步，不改战斗结果。
func _sync_guide() -> void:
	if _guide == null:
		return
	var blocked := (_login != null and _login.visible) or (_settings != null and _settings.visible) or (_offline_popup != null and _offline_popup.visible) or (_popup != null and _popup.visible) or (_item_popup != null and _item_popup.visible) or (_success_popup != null and _success_popup.visible) or _break_open or _page == PAGE_BATTLE or _page == PAGE_FOG_BATTLE
	_guide.sync(_state, blocked)
	var page := PAGE_BREAKTHROUGH if _break_open else _page
	var step := _guide.step()
	if step != "" and NewbieGuide.page_completes(step, page):
		var key := "%s>%s" % [step, page]
		if _guide_auto_key != key:
			_guide_auto_key = key
			_request_guide("complete", step)
	_guide.point_at(_guide_anchor(_guide.target()))


func _guide_anchor(target: String) -> Vector2:
	if target == "cultivation" and _top_bar != null:
		var rect := _top_bar.get_global_rect()
		return rect.position + Vector2(rect.size.x * 0.5, minf(rect.size.y, 220.0))
	if target == "breakthrough" and _tab_bar != null and _tab_bar.center_button() != null:
		return _tab_bar.center_button().get_global_rect().get_center()
	if _tab_bar != null and target in ["adventure", "bag", "cave", "cultivate"]:
		return _tab_bar.icon_center(target)
	return Vector2.ZERO


func _on_replay_guide() -> void:
	if _mock:
		_toast.say_neutral("演示模式不记录引导")
		return
	_settings.close()
	_guide_auto_key = ""
	_request_guide("replay", "")


func _request_guide(op: String, step: String) -> void:
	if _mock:
		return
	if _guide_busy:
		_guide_pending = {"op": op, "step": step}
		return
	_guide_busy = true
	var result := await _post("/api/v1/me/guide", {"op": op, "step": step})
	_guide_busy = false
	if int(result.get("code", 0)) != 200:
		_guide_auto_key = ""
		if _toast != null:
			_toast.say(PlayerApi.error_message(result), false)
	else:
		_apply_action_state(result if result.has("state") else {"state": result})
	if not _guide_pending.is_empty():
		var next: Dictionary = _guide_pending
		_guide_pending = {}
		_request_guide(str(next.get("op", "")), str(next.get("step", "")))


## 退出登录：作废并清掉令牌和账号记录，停心跳、清空本账号的界面数据，回到登录页（可以登录别的账号）。
func logout() -> void:
	_navigation_epoch += 1
	_fog_open_epoch += 1
	if _fog_page != null: _fog_page.stop_route()
	var session_token := PlayerApi.token()
	PlayerApi.forget_session()
	_session += 1
	_timer.stop()
	_busy = false
	if _break_open:
		_close_breakthrough()
	if _page == PAGE_BATTLE and _battle_page.is_running():
		_battle_page.abort()  # 首领战打到一半退出登录：本地预演作废、不提交（同撤退）
	_popup.close_popup()
	_settings.close()
	_state = {}
	_account = {}
	_guide_auto_key = ""
	_guide_pending = {}
	_sync_guide()
	_offline_shown_id = ""
	_selected_stage = ""
	_selected_realm = ""
	_notices = NoticeQueue.new()
	# 背包「新」标记记的是上一个账号的物品，换账号后重新按首次进入处理
	var flags_path := "user://item_flags_mock.json" if _mock else "user://item_flags.json"
	DirAccess.remove_absolute(ProjectSettings.globalize_path(flags_path))
	_flags = ItemFlags.at(flags_path)
	if not _mock:
		_content = {}  # 下次登录可能换了服务器地址，重新拉内容
	_show_page(PAGE_CULTIVATE)
	_login.reset_for_logout()
	_login.show()
	if not _mock and not session_token.is_empty():
		await PlayerApi.revoke(session_token)  # 让服务器作废旧令牌；网络失败也不影响本机已退出


func session_id() -> int:
	return _session


func _open_mail() -> void:
	if _mail_box == null:
		return
	if _mock:
		_mail_box.open_demo()
		return
	await _mail_box.open_live()


func _on_mail_state(state: Dictionary) -> void:
	if state.is_empty():
		return
	_state = state
	_render(false)


func _on_mail_counts(mail: Dictionary) -> void:
	if typeof(_state) != TYPE_DICTIONARY:
		return
	_state["mail"] = mail
	if _top_bar != null:
		_top_bar.bind(_state)


func _show_quiz(result: Dictionary) -> void:
	if _quiz_page == null:
		return
	_quiz_page.show_status(result)
	if _home_page != null and _home_page.has_method("set_quiz_caption"):
		_home_page.set_quiz_caption(_quiz_caption(result))


func _quiz_caption(data: Dictionary) -> String:
	if bool(data.get("finished", false)):
		return "今日已答"
	if str(data.get("phase", "")) == "open":
		return "论道进行中"
	if str(data.get("phase", "")) == "after":
		return "今日已散场"
	return "午时论道"


func _open_road() -> void:
	if _road_page == null:
		return
	if _mock:
		_toast.say_neutral("演示模式暂不支持逢识")
		return
	if _busy:
		return
	_busy = true
	var result := await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/acquaintance", {}, PlayerApi.token())
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	_road_page.show_status(result)
	_road_page.visible = true
	await _refresh_state()


func _road_post(body: Dictionary) -> void:
	if _road_page == null or _busy:
		return
	_busy = true
	var result := await _post("/api/v1/me/acquaintance/act", body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var notice := str(result.get("notice", ""))
	if not notice.is_empty() and notice != "<null>":
		_toast.say(notice)
	_road_page.show_status(result)
	await _refresh_state()


func _open_tower() -> void:
	if _tower_page == null:
		return
	if _mock:
		_toast.say_neutral("演示模式暂不支持通天塔")
		return
	if _busy:
		return
	_busy = true
	var result := await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/tower", {}, PlayerApi.token())
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	_tower_page.show_status(result)
	_tower_page.visible = true
	await _refresh_state()


func _tower_post(path: String, body: Dictionary) -> void:
	if _tower_page == null or _busy:
		return
	_busy = true
	var result := await _post(path, body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var notice := str(result.get("notice", ""))
	if not notice.is_empty():
		_toast.say(notice)
	_tower_page.show_status(result)
	await _refresh_state()


func _open_beast() -> void:
	if _beast_page == null:
		return
	if _mock:
		_toast.say_neutral("演示模式暂不支持灵宠")
		return
	if _busy:
		return
	_busy = true
	var result := await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/beasts", {}, PlayerApi.token())
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	_beast_page.show_status(result)
	_beast_page.visible = true
	await _refresh_state()


func _beast_post(path: String, body: Dictionary) -> void:
	if _beast_page == null or _busy:
		return
	_busy = true
	var result := await _post(path, body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var notice := str(result.get("notice", ""))
	if not notice.is_empty():
		_toast.say(notice)
	_beast_page.show_status(result)
	await _refresh_state()


func _open_quiz() -> void:
	if _quiz_page == null:
		return
	if _mock:
		_toast.say_neutral("演示模式暂不支持午时论道")
		return
	if _busy:
		return
	_busy = true
	var result := await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/quiz", {}, PlayerApi.token())
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	_show_quiz(result)
	_quiz_page.visible = true


func _quiz_post(path: String, body: Dictionary) -> void:
	if _quiz_page == null or _busy:
		return
	_busy = true
	var result := await _post(path, body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var notice := str(result.get("notice", ""))
	var detail := str(result.get("detail", ""))
	if not notice.is_empty():
		_toast.say(notice if detail.is_empty() else "%s %s" % [notice, detail])
	_show_quiz(result)
	if bool(result.get("finished", false)):
		await _refresh_state()


## 心跳：拉 /me/state，服务器按“距上次请求不超过在线窗口”判在线并结算击杀、掉落。
func _refresh_state() -> void:
	if _mock:
		_state = ProtoMock.tick(_state, _content, _timer.wait_time) if ProtoMock.available() else _state
		_heartbeats += 1
		_render(true)
		return
	if PlayerApi.token().is_empty() or _busy:
		return
	if _page == PAGE_BATTLE and (_battle_page.is_running() or _battle_page.is_settling()):
		return
	if _content.is_empty():
		var content := await PlayerApi.fetch_content()
		if int(content.get("code", 0)) == 200:
			_content = content
			Catalog.apply(_content)
		else:
			_set_status("后台还没有发布内容，暂时不能修炼。")
			return
	var session := _session
	var state := await PlayerApi.fetch_state()
	if session != _session or PlayerApi.token().is_empty():
		return  # 等结果期间退出登录了：旧账号的数据不要再画
	if int(state.get("code", 0)) != 200:
		_set_status(PlayerApi.error_message(state))
		return
	_heartbeats += 1
	_state = state
	if CombatFlow.content_changed(state, _content):
		var fresh := await PlayerApi.fetch_content()
		if int(fresh.get("code", 0)) == 200:
			_content = fresh
			Catalog.apply(_content)
	var wanted := heartbeat_seconds(state)
	if not is_equal_approx(_timer.wait_time, wanted):
		_timer.wait_time = wanted
	_render(true)
	if not _combat_recovery_checked:
		_combat_recovery_checked = true
		await _recover_timeline_battle()
	_maybe_show_offline()
	_sync_notices(state.get("notices", []))


## feedback = true 时（心跳 / 行动返回的新结算）把击杀、掉落反馈给修炼页。
## 只重画当前看得见的那一页。藏着的页等切过去再画，避免每次心跳把历练、洞府、背包、功法整树拆掉，把点击堵在主线程上。
func _render(feedback: bool = false) -> void:
	_top_bar.bind(_state)
	_apply_layout()
	_bind_open_page()
	if feedback:
		var last: Variant = _state.get("lastSettle", null)
		if typeof(last) == TYPE_DICTIONARY:
			_enrich_drops((last as Dictionary).get("drops", []))
			var lines := WaveView.feedback(last as Dictionary, _reward_name)
			if not lines.is_empty():
				_home_page.show_feedback(lines)
			_home_page.show_gains(last as Dictionary)
			_fly_drops(lines)
			_stage_drops()
			_toast_auto_challenge()
			_toast_idle_boss()
	_flags.adopt_if_first_run(_item_ids())
	_update_dots()
	_sync_guide()


func _bind_open_page() -> void:
	if _state.is_empty():
		return
	if _break_open:
		_bind_breakthrough()
		return
	match _page:
		PAGE_CULTIVATE:
			_home_page.bind(_state, _content, _next_realm_name())
		PAGE_ADVENTURE:
			_stage_render()
		PAGE_BAG:
			_bag_page.bind(_state, _content, _flags)
		PAGE_SKILL:
			_skill_page.bind(_state, _content)
		PAGE_CAVE:
			_cave_page.bind(_state, _content)
		PAGE_BREAKTHROUGH:
			_bind_breakthrough()


func _next_realm_name() -> String:
	var breakthrough: Dictionary = _state.get("breakthrough", {}) if typeof(_state.get("breakthrough", null)) == TYPE_DICTIONARY else {}
	return _realm_name(BagModel.plain(breakthrough.get("nextSlug", null)))


func _bind_breakthrough() -> void:
	var breakthrough: Dictionary = _state.get("breakthrough", {}) if typeof(_state.get("breakthrough", null)) == TYPE_DICTIONARY else {}
	var next_slug := BagModel.plain(breakthrough.get("nextSlug", null))
	_breakthrough_page.bind(_state, _content, _realm_name(next_slug), _realm_after(next_slug))


## 掉落物飞进底栏背包（float_drop/drop_fly + bag_pulse，README 3b/3c）：只在修炼页、只飞这次结算真的进了背包的物品
## （最多 3 件；背包满没拿到的不飞）。起点 = 波次卡片掉落行里的物品格，终点 = 底栏背包图标；到达时背包图标跳一下。
func _fly_drops(lines: Array[Dictionary]) -> void:
	if _page != PAGE_CULTIVATE or not _home_page.is_visible_in_tree() or not QFx.has(QFx.DROP_FLY):
		return
	var drops := lines.filter(func(l: Dictionary) -> bool: return str(l.get("kind", "")) == "drop")
	if drops.is_empty():
		return
	var starts := _home_page.drop_slot_centers()
	var target := _tab_bar.icon_center("bag")
	var fallback := _home_page.sheet_anchor().get_global_rect().get_center()
	var shown := drops.slice(maxi(0, drops.size() - 3))
	for index in shown.size():
		var line: Dictionary = shown[index]
		var view := QKit.reward_view(_content, str(line.get("slug", "")))
		if view.texture == null:
			continue
		var fly := QFx.make(QFx.DROP_FLY) as Node2D
		fly.name = "DropFly"
		fly.set("icon", view.texture)
		fly.set("icon_size", 100.0)
		_fx_layer.add_child(fly)
		var start: Vector2 = starts[mini(index, starts.size() - 1)] if not starts.is_empty() else fallback
		fly.connect("arrived", func() -> void: _tab_bar.pulse("bag"))
		get_tree().create_timer(0.2 * index).timeout.connect(func() -> void:
			if is_instance_valid(fly):
				fly.call("fly", start, target))


## 历练页挂机特效：这次结算真的进了背包的掉落（不含背包满没拿到 / 自动分解的），下一只怪死时从怪身上弹出、飞进底栏「背包」。
## 只在历练页可见时传（不在历练页时攒着会在之后凭空弹出）；最多 3 件。
func _stage_drops() -> void:
	if _page != PAGE_ADVENTURE or not _stage_page.is_visible_in_tree():
		return
	var icons: Array[Texture2D] = []
	var last: Dictionary = _state.get("lastSettle", {}) if typeof(_state.get("lastSettle", null)) == TYPE_DICTIONARY else {}
	for row in last.get("drops", []):
		if typeof(row) != TYPE_DICTIONARY or bool((row as Dictionary).get("dropped", false)) or bool((row as Dictionary).get("decomposed", false)):
			continue
		var view := QKit.reward_view(_content, str((row as Dictionary).get("itemSlug", "")))
		if view.texture != null and icons.size() < 3:
			icons.append(view.texture)
	if icons.is_empty():
		return
	_stage_page.set_bag_target(_tab_bar.label_center("bag"))
	_stage_page.queue_drops(icons)


## 下一境界之后再下一个境界的名字（突破页第三个节点）；没有返回空串。
func _realm_after(slug: String) -> String:
	var rows: Array = _content.get("realms", [])
	for index in rows.size():
		if typeof(rows[index]) == TYPE_DICTIONARY and str((rows[index] as Dictionary).get("slug", "")) == slug and index + 1 < rows.size():
			return str((rows[index + 1] as Dictionary).get("displayName", ""))
	return ""


func _stage_render() -> void:
	# 第三批：历练页列出全部章节和关卡（能不能打看服务器 stageAccess），默认选中第一个「能打没打过」的关卡。
	var chapters := StageAccessView.chapters(_content, _state)
	# 换了境界（突破后）就重新选默认关卡：新解锁的关卡优先。
	var realm_now := str(_state.get("realmSlug", ""))
	if realm_now != _selected_realm:
		_selected_realm = realm_now
		_selected_stage = ""
	if StageAccessView.chapter_of(chapters, _selected_stage).is_empty():
		_selected_stage = StageAccessView.default_stage(chapters)
	_stage_page.bind(_state, _content, _selected_stage)
	if _page == PAGE_ADVENTURE:
		_backdrop.show_background(_page_background(_page))


## 页面背景：历练页用挂机所在关卡的章节背景，首领战用这关的章节背景（后台章节 bgKey）；没有就用默认的。
func _page_background(page: String) -> String:
	var fallback := str(PAGE_BACKGROUNDS.get(page, "home"))
	var slug := ""
	if page == PAGE_ADVENTURE:
		var wave: Variant = _state.get("wave", null)
		slug = BagModel.plain((wave as Dictionary).get("stageSlug", null)) if typeof(wave) == TYPE_DICTIONARY else ""
		if slug.is_empty():
			slug = _selected_stage
	elif page == PAGE_BATTLE:
		slug = _battle_page.stage_slug
	else:
		return fallback
	var chapter := StageAccessView.chapter_row(_content, BagModel.plain(_stage_def(slug).get("chapterSlug", null)))
	var name := ArtLib.chapter_bg_name(BagModel.plain(chapter.get("bgKey", null)))
	# 首领战：每章竖版战斗背景（1080×1640，章节 battleBgKey，没配跟随 bgKey）；没有就用章节背景
	if page == PAGE_BATTLE:
		var battle_bg := ArtLib.battle_bg_name(chapter)
		if not battle_bg.is_empty():
			return battle_bg
	return name if not name.is_empty() else fallback


## 结算里后台替玩家自动挑战了首领（lastSettle.autoChallenge）：提示一次，提示完从状态里拿掉，重画时不再弹。
func _toast_auto_challenge() -> void:
	var last: Variant = _state.get("lastSettle", null)
	var text := StageAccessView.auto_challenge_text(last)
	if text.is_empty():
		return
	var win := bool(((last as Dictionary).get("autoChallenge", {}) as Dictionary).get("win", false))
	(last as Dictionary).erase("autoChallenge")
	_toast.say(text, win, 4.0)


## 第四批：挂机刷出来的首领（lastSettle.idleBoss，在线 / 离线结算都有）：提示一次，带「行囊已满」。
func _toast_idle_boss() -> void:
	var last: Variant = _state.get("lastSettle", null)
	var text := StageAccessView.idle_boss_text(last)
	if text.is_empty():
		return
	var win := int(((last as Dictionary).get("idleBoss", {}) as Dictionary).get("wins", 0)) > 0
	(last as Dictionary).erase("idleBoss")
	_toast.say(text, win, 4.0)


## 页签红点：能突破、背包里有新物品、有更强的装备可换。
func _update_dots() -> void:
	var view := BreakthroughView.build(_state)
	var gain := float((_state.get("cultivationRate", {}) as Dictionary).get("gainPerTick", 0)) if typeof(_state.get("cultivationRate", null)) == TYPE_DICTIONARY else 0.0
	_tab_bar.set_center("max" if not bool(view.has_next) else ("ready" if bool(view.can_start) else "hint"), _realm_name(BagModel.plain(_breakthrough_info().get("nextSlug", null))) if bool(view.has_next) else "已圆满")
	_tab_bar.set_dot(PAGE_CULTIVATE, false)
	_tab_bar.set_dot(PAGE_ADVENTURE, gain > 0.0 and bool(view.cultivation_ok) and not bool(view.boss_ok))
	var bag_sig := hash([_state.get("items", []), _state.get("slotEnhances", null), _state.get("enhanceExp", 0), _state.get("essence", null), _flags.seen, _page == PAGE_BAG, _content.get("contentVersion", 0)])
	if bag_sig != _dot_bag_sig:
		_dot_bag_sig = bag_sig
		var bag := BagModel.from_state(_state, _content, _flags.seen)
		var fresh := false
		for item in bag.items:
			if not bool(item.get("equipped", false)) and bool(item.get("is_new", false)) and _page != PAGE_BAG:
				fresh = true
		_dot_bag_on = fresh or not EquipModel.best_upgrades(bag).is_empty()
		_dot_bag_full = bag.is_full()
	_tab_bar.set_dot(PAGE_BAG, _dot_bag_on)
	_tab_bar.set_full(PAGE_BAG, _dot_bag_full)  # 第五批 §17.5：满包时红点换 badge_full
	var dongfu: Dictionary = _state.get("dongfu", {}) if typeof(_state.get("dongfu", null)) == TYPE_DICTIONARY else {}
	var claimable: Dictionary = dongfu.get("claimable", {}) if typeof(dongfu.get("claimable", null)) == TYPE_DICTIONARY else {}
	_tab_bar.set_dot(PAGE_CAVE, int(claimable.get("plots", 0)) + int(claimable.get("alchemy", 0)) + int(claimable.get("scripture", 0)) > 0)


func _item_ids() -> Array:
	var ids: Array = []
	for row in _state.get("items", []):
		if typeof(row) == TYPE_DICTIONARY:
			ids.append(str((row as Dictionary).get("id", "")))
	return ids


func _select_stage(slug: String) -> void:
	_selected_stage = slug
	_stage_render()


# ───────── 离线收益弹窗 ─────────

## state.offlineReport 有内容（服务器给了且没确认过）就弹窗，同一份自动只弹一次。
## 更新门控：检查中 / 更新弹窗开着 / 用户已选更新 → 本次不弹（两窗禁止叠）。
## 点空白关掉后 _offline_shown_id 仍记着 → 不自动再弹；修炼页宝箱可 _reopen_offline。
func _maybe_show_offline() -> void:
	if _defer_offline_for_update or _update_gate_pending or _update_prompt_showing:
		return
	if _break_open or (_success_popup != null and _success_popup.visible):
		return
	if _popup != null and _popup.visible:
		return
	if _page == PAGE_BATTLE and _battle_page != null and _battle_page.is_settling():
		return
	var report: Variant = _state.get("offlineReport", null)
	if typeof(report) != TYPE_DICTIONARY or (report as Dictionary).is_empty():
		return
	var id := str((report as Dictionary).get("id", ""))
	if id.is_empty() or id == _offline_shown_id or _offline_popup.visible:
		return
	_show_offline_report(report as Dictionary)


func _show_offline_report(report: Dictionary) -> void:
	var id := str(report.get("id", ""))
	var bonus_bp := float((_state.get("cultivationRate", {}) as Dictionary).get("bonusBp", 0)) if typeof(_state.get("cultivationRate", null)) == TYPE_DICTIONARY else 0.0
	var power := float(_state.get("power", -1))
	var view := OfflineView.build(report, SkillView.running_name(_state, _content), bonus_bp / 100.0, _reward_name, power)
	if view.is_empty():
		return
	_offline_shown_id = id
	_offline_popup.show_report(view)
	_home_page.set_offline_pending(true)


## 点空白 / 右上角：只收起，不 ack；报告留着，宝箱红点可再开。
func _on_offline_dismissed(_report_id: String) -> void:
	if _offline_popup.visible:
		_offline_popup.close_popup()
	_home_page.set_offline_pending(_has_pending_offline())
	_maybe_show_notice.call_deferred()
	_sync_guide.call_deferred()


## 修炼页宝箱：把未 ack 的离线收益再弹出来（更新门控期间不抢）。
func _reopen_offline() -> void:
	if _defer_offline_for_update or _update_gate_pending or _update_prompt_showing:
		_toast.say("请先处理版本更新", false)
		return
	if _popup != null and _popup.visible:
		return
	if _offline_popup.visible:
		return
	var report: Variant = _state.get("offlineReport", null)
	if typeof(report) != TYPE_DICTIONARY or (report as Dictionary).is_empty():
		_home_page.set_offline_pending(false)
		return
	_offline_shown_id = ""  # 允许同一份再开
	_show_offline_report(report as Dictionary)


func _has_pending_offline() -> bool:
	var report: Variant = _state.get("offlineReport", null)
	return typeof(report) == TYPE_DICTIONARY and not (report as Dictionary).is_empty()


## 点「一键领取」：告诉服务器已读（修为早已入账），成功才关；失败留着可再点。
func _on_offline_ack(report_id: String) -> void:
	var result := await _post("/api/v1/me/offline-reports/%s/ack" % report_id.uri_encode())
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		_offline_popup.claim_button().disabled = false
		return
	_offline_popup.close_popup()
	_maybe_show_notice.call_deferred()
	if _state.get("offlineReport", null) != null and str((_state.get("offlineReport", {}) as Dictionary).get("id", "")) == report_id:
		_state["offlineReport"] = null
	_home_page.set_offline_pending(false)


# ───────── 后台公告 ─────────

func _sync_notices(notices: Variant) -> void:
	_notices.sync(notices if typeof(notices) == TYPE_ARRAY else [])
	_maybe_show_notice()


## 有排队的公告、且眼下没有别的弹窗 / 突破 / 战斗时才弹；否则等下次心跳或弹窗关掉再试。
func _maybe_show_notice() -> void:
	if _notices.current.is_empty() or _announcement == null or not _announcement.showing_id.is_empty():
		return
	if _popup.visible or (_settings != null and _settings.visible) or _offline_popup.visible or _item_popup.visible or _success_popup.visible or _break_open or _login.visible:
		return
	if _page == PAGE_BATTLE and _battle_page.is_running():
		return
	_announcement.show_notice(_notices.current)


func announcement_queue() -> NoticeQueue:
	return _notices


func _on_notice_ack(notice_id: String) -> void:
	if str(_notices.current.get("id", "")) == notice_id:
		_notices.close_current(true)
	if not _mock and not PlayerApi.token().is_empty():
		var result := await PlayerApi.dismiss_notice(PlayerApi.token(), notice_id)
		if int(result.get("code", 0)) >= 300 and OS.is_debug_build():
			print("[notice] 公告已读没告诉服务器：", PlayerApi.error_message(result))
	_maybe_show_notice.call_deferred()


# ───────── 首领战 ─────────

func _open_battle(slug: String) -> void:
	if _busy:
		return
	_selected_stage = slug
	var stage := _stage_def(slug)
	if stage.is_empty():
		return
	var bag := BagModel.from_state(_state, _content, {})
	var gate := bag.challenge_gate()
	_battle_page.open_stage(_state, _content, stage, gate, str(_state.get("realmName", "")))
	_show_page(PAGE_BATTLE)


## 首领战「撤退」：运行中先确认；服务端将当前会话记为失败，不发胜利掉落。
func _on_battle_powerup() -> void:
	await _leave_timeline_battle()
	_show_page(PAGE_BAG)
	_toast.say_neutral("去强化装备或突破境界，提升战力后再挑战")


func _on_battle_retreat(running: bool) -> void:
	if not running:
		_leave_timeline_battle()
		return
	_popup.clear_content()
	var hint := UiKit.label("撤退将视为挑战失败", UiTokens.FS_BODY, UiTokens.TEXT, HORIZONTAL_ALIGNMENT_CENTER)
	hint.name = "RetreatHint"
	_popup.body.add_child(hint)
	_popup.set_actions([
		{"text": "继续战斗", "variation": MainTheme.VAR_SECONDARY},
		{"text": "撤退", "variation": MainTheme.VAR_PRIMARY, "callback": func() -> void:
			_on_timeline_settle(_battle_page.combat_id, "retreat")},
	])
	_popup.open_popup("撤退", true)


## 兼容旧测试入口；只读取已存在战斗会话的权威结算。
func _on_battle_submit(_slug: String) -> void:
	# Compatibility entry: never simulate or grant a second independent fight.
	await _on_timeline_settle(_battle_page.combat_id, "complete")


# ───────── 突破 ─────────

## 底栏突破钮 / 顶栏修为条右侧状态钮：已到最高境界不响应（按钮本身也禁用）；其余打开突破弹窗
## （条件不满足时弹窗里写清差什么，开始按钮不可点；未满足的击败条件行可点进关）。
func _on_center_pressed() -> void:
	var view := BreakthroughView.build(_state)
	if not bool(view.has_next):
		_toast.say_neutral(str(view.hint))
		return
	if not bool(view.can_start):
		var tip := str(view.hint)
		if not tip.is_empty():
			_toast.say_neutral(tip)
	_open_breakthrough()


func _open_breakthrough() -> void:
	# 突破与离线/更新互斥：先收起离线（未 ack），避免叠盖（FINDINGS 弹窗互不遮挡）。
	if _offline_popup != null and _offline_popup.visible:
		_offline_popup.visible = false
	if _update_prompt_showing:
		_toast.say("请先处理版本更新", false)
		return
	if not _break_open:
		_page_before_break = _page
	_break_open = true
	_break_gen += 1
	_sync_guide()
	_breakthrough_page.hide_success_banner()
	_bind_breakthrough()
	_break_layer.visible = true
	_breakthrough_page.visible = true
	_breakthrough_page.pop_in()


## 关闭突破弹窗：逻辑上立刻关（breakthrough_open() 变 false），画面播完关闭动画再隐藏。
func _close_breakthrough() -> void:
	if not _break_open:
		return
	_break_open = false
	_break_gen += 1
	_bind_open_page()
	var gen := _break_gen
	_breakthrough_page.pop_out(func() -> void:
		if gen == _break_gen and not _break_open:
			_break_layer.visible = false
			_breakthrough_page.visible = false
			_maybe_show_offline.call_deferred()
			_maybe_show_notice.call_deferred())


func breakthrough_open() -> bool:
	return _break_open


func _on_breakthrough() -> void:
	if _busy:
		return
	_busy = true
	_breakthrough_page.set_busy(true)
	var before := _state.duplicate(true)
	var unlocks := BreakthroughView.unlocks(before, _content)
	# 充能动画和请求同时开始；成功要等充能播完再播成功特效，最后弹「突破成功」结算
	_breakthrough_page.play_charge()
	var started := Time.get_ticks_msec()
	var result := await _post("/api/v1/me/breakthrough")
	if int(result.get("code", 0)) != 200:
		_busy = false
		_breakthrough_page.finish_fx()
		_render()
		_toast.say(PlayerApi.error_message(result), false)
		return
	var outcome: Dictionary = result.get("result", {})
	_apply_action_state(result)
	if bool(outcome.get("success", false)):
		var left := CHARGE_SECONDS - float(Time.get_ticks_msec() - started) / 1000.0
		if _breakthrough_page.break_fx() != null and left > 0.0:
			await get_tree().create_timer(left).timeout
		await _breakthrough_page.play_success()
		_busy = false
		# 成功结算单独一层：藏突破确认窗，丢掉「已变成下一层」的 pending bind，避免标题「突破·三层」压住「一层→二层」
		_breakthrough_page.clear_pending_bind()
		_breakthrough_page.finish_fx(false)
		_breakthrough_page.hide_success_banner()
		_break_open = false
		_break_layer.visible = false
		_breakthrough_page.visible = false
		_success_popup.show_success(BreakthroughView.success_summary(before, _state), unlocks)
	else:
		_busy = false
		_breakthrough_page.finish_fx()
		_toast.say("突破失败，损失修为 %s" % CultivationFormat.amount(float(outcome.get("lostCultivation", 0))), false)


## 选择挂机刷怪关卡（slug 为空 = 自动）。
func _on_idle_stage(slug: String) -> void:
	if _busy:
		return
	_busy = true
	var result := await _post("/api/v1/me/idle-stage", {"stageSlug": null if slug.is_empty() else slug})
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	# 真实服务器直接返回状态本体，演示模式返回 {state}。
	_apply_action_state(result if result.has("state") else {"state": result})


func _apply_action_state(result: Dictionary) -> void:
	var state: Variant = result.get("state", {})
	if typeof(state) == TYPE_DICTIONARY:
		_state = state
		_state["code"] = 200
		_render(true)


## 洞府药园 / 炼丹写操作。成功后整表刷新（背包与 state.dongfu）；409 BAG_FULL / QUEUE_FULL 用服务器中文文案 toast。
func _on_dongfu_action(kind: String, payload: Dictionary) -> void:
	if _busy:
		return
	if kind == "toast":
		_toast.say_neutral(str(payload.get("text", "")))
		return
	if _mock:
		_toast.say_neutral("演示模式暂不支持洞府操作")
		return
	var path := ""
	var body: Dictionary = {}
	var ok_text := ""
	match kind:
		"garden_plant":
			path = "/api/v1/me/dongfu/garden/plant"
			body = {"slot": int(payload.get("slot", 0)), "seedSlug": str(payload.get("seedSlug", ""))}
			ok_text = "种植成功"
		"garden_claim":
			path = "/api/v1/me/dongfu/garden/claim"
			if payload.has("slot"):
				body = {"slot": int(payload.get("slot", 0))}
			ok_text = "草药已入行囊"
		"garden_buy_seed":
			path = "/api/v1/me/dongfu/garden/buy-seed"
			body = {"seedSlug": str(payload.get("seedSlug", ""))}
			ok_text = "兑换成功"
		"alchemy_start":
			path = "/api/v1/me/dongfu/alchemy/start"
			body = {"recipeSlug": str(payload.get("recipeSlug", ""))}
			ok_text = "开始炼丹"
		"scripture_start":
			path = "/api/v1/me/dongfu/scripture/start"
			body = {"skillSlug": str(payload.get("skillSlug", ""))}
			ok_text = "开始研修"
		"scripture_cancel":
			path = "/api/v1/me/dongfu/scripture/cancel"
			body = {"jobId": str(payload.get("jobId", ""))}
			ok_text = "已取消，技能书已退回"
		"scripture_claim":
			path = "/api/v1/me/dongfu/scripture/claim"
			body = {"jobId": str(payload.get("jobId", ""))} if str(payload.get("jobId", "")) != "" else {}
			ok_text = "研修完成"
		"alchemy_trial":
			path = "/api/v1/me/dongfu/alchemy/trial"
			body = {
				"materials": payload.get("materials", []),
				"buyExtra": bool(payload.get("buyExtra", false)),
			}
			ok_text = "试炼完成"
		"alchemy_claim":
			path = "/api/v1/me/dongfu/alchemy/claim"
			if payload.has("jobId") and not str(payload.get("jobId", "")).is_empty():
				body = {"jobId": str(payload.get("jobId", ""))}
			ok_text = "丹药已入行囊"
		"dongfu_allocate":
			path = "/api/v1/me/dongfu/allocate"
			body = {"garden": int(payload.get("garden", 0)), "alchemy": int(payload.get("alchemy", 0))}
			ok_text = "傀儡已分配"
		"puppet_assign":
			path = "/api/v1/me/dongfu/puppet/assign"
			body = {
				"meat": int(payload.get("meat", 0)),
				"wood": int(payload.get("wood", 0)),
				"herb": int(payload.get("herb", 0)),
				"stone": int(payload.get("stone", 0)),
			}
			ok_text = "产线已派工"
		"puppet_upgrade":
			path = "/api/v1/me/dongfu/puppet/upgrade"
			body = {"line": str(payload.get("line", ""))}
			ok_text = "产线已升级"
		"puppet_hire":
			path = "/api/v1/me/dongfu/puppet/hire"
			body = {}
			ok_text = "已招傀儡"
		"forge_start":
			path = "/api/v1/me/dongfu/forge/start"
			body = {"blueprintSlug": str(payload.get("blueprintSlug", ""))}
			ok_text = "开始炼器"
		"forge_claim":
			path = "/api/v1/me/dongfu/forge/claim"
			if payload.has("jobId") and not str(payload.get("jobId", "")).is_empty():
				body = {"jobId": str(payload.get("jobId", ""))}
			ok_text = "装备已入行囊"
		"dongfu_upgrade":
			path = "/api/v1/me/dongfu/upgrade"
			body = {"facility": str(payload.get("facility", ""))}
			ok_text = "升级成功"
		"dongfu_array_complete":
			path = "/api/v1/me/dongfu/array/complete"
			body = {
				"puzzleId": str(payload.get("puzzleId", "")),
				"dayKey": str(payload.get("dayKey", "")),
				"rots": payload.get("rots", []),
			}
			ok_text = "灵脉已接引"
		"enhance", "enhance_max":
			# 洞府强化阵：直接调现有 enhance API，成功留洞府（不跳行囊）
			await _enhance(str(payload.get("itemId", "")), kind == "enhance_max")
			return
		_:
			return
	_busy = true
	var result := await _post(path, body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	if kind == "alchemy_trial":
		var data: Variant = result.get("data", {})
		var payload_out: Dictionary = data if typeof(data) == TYPE_DICTIONARY else {}
		# 兼容 data 包一层或直接回业务字段
		if not payload_out.has("tier") and typeof(result.get("tier", null)) != TYPE_NIL:
			payload_out = result
		var tier := str(payload_out.get("tier", ""))
		var unlocked := str(payload_out.get("unlockedRecipeSlug", ""))
		if tier == "perfect":
			ok_text = "悟得丹方！" if unlocked.is_empty() else "悟得丹方：%s" % unlocked
		elif tier == "imperfect":
			ok_text = "炼出残次丹"
		elif tier == "fail":
			ok_text = "试炼失败"
	_toast.say(ok_text)
	# 接口只回 dongfu（+gained），背包变化需再拉 /me/state
	await _refresh_state()


## 所有会改变状态的请求都走这里：演示模式用内存里的假数据，正式模式调服务器。
func _post(path: String, body: Dictionary = {}) -> Dictionary:
	if _mock:
		if ProtoMock.available():
			return ProtoMock.handle(path, body, _state, _content)
		return UiMock.handle(path, body, _state, _content)
	return await PlayerApi.post_action(path, body)


## 行囊页、角色页发来的操作。分解（单件 / 分解弹窗多选）都走批量接口 POST /me/items/decompose。
func _on_page_action(kind: String, ids: Array) -> void:
	if _busy:
		return
	match kind:
		"equip_many":
			await _equip_many(ids)
		"equip":
			await _item_action(str(ids[0]), "equip")
		"unequip":
			await _item_action(str(ids[0]), "unequip")
		"use":
			await _item_action(str(ids[0]), "use")
		"enhance":
			await _enhance(str(ids[0]), false)
		"enhance_max":
			await _enhance(str(ids[0]), true)
		"breakthrough":
			await _breakthrough(str(ids[0]))
		"decompose":
			await _decompose_many(ids)
		"open_salvage":
			open_salvage()
		"toast":
			_toast.say_neutral(str(ids[0]) if not ids.is_empty() else "")


func _on_skill_action(kind: String, slug: String) -> void:
	if _busy or slug.is_empty():
		return
	_busy = true
	var path := "/api/v1/me/skills/%s/%s" % [slug.uri_encode(), "run" if kind == "run" else "stop"]
	var body := {"slot": "run_1"} if kind == "run" else {}
	var result := await _post(path, body)
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	_toast.say("已运转" if kind == "run" else "已卸下")
	_apply_action_state(result)


func _item_action(item_id: String, action: String) -> void:
	if item_id.is_empty():
		return
	_busy = true
	var result := await _post("/api/v1/me/items/%s/%s" % [item_id.uri_encode(), action])
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	if action == "use":
		var used: Dictionary = result.get("used", {})
		if not used.is_empty():
			if used.has("cultivationGain"):
				_toast.say("服下丹药，修为 +%s" % CultivationFormat.amount(float(used.get("cultivationGain", 0))))
			elif used.has("buffStat"):
				var buff_stat := str(used.get("buffStat", ""))
				var buff_labels := {"attack": "攻击", "defense": "防御", "hp": "气血", "maxHp": "气血", "speed": "速度"}
				var buff_name: String = str(buff_labels.get(buff_stat, buff_stat))
				_toast.say("服下丹药，%s临时提升已生效" % buff_name)
			else:
				_toast.say("使用成功")
		else:
			var learned: Dictionary = result.get("learned", {})
			if learned.has("convertedCultivation"):
				_toast.say("技能已圆满，转为修为 %s" % CultivationFormat.amount(float(learned.get("convertedCultivation", 0))))
			else:
				_toast.say("学会了，现在是 %s 层" % str(learned.get("level", "")))
	_apply_action_state(result)


func _enhance(item_id: String, to_max: bool) -> void:
	_busy = true
	var result := await _post("/api/v1/me/items/%s/enhance" % item_id.uri_encode(), {"toMax": to_max})
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var done: Dictionary = result.get("enhanced", {})
	var spent_essence := int(done.get("spentEssence", 0))
	var message := ("强化成功 +%d → +%d，消耗炼器精粹 %d" % [int(done.get("fromLevel", 0)), int(done.get("toLevel", 0)), spent_essence]) if done.has("spentEssence") else ("强化成功 +%d → +%d，消耗强化经验 %d" % [int(done.get("fromLevel", 0)), int(done.get("toLevel", 0)), int(done.get("spentExp", 0))])
	if done.get("blockedByBreakthrough", null) != null:
		message += "。已到突破节点 +%d，需要先突破" % int(done.get("blockedByBreakthrough", 0))
	_toast.say(message)
	_apply_action_state(result)
	# 回到这件装备的详情，方便连续强化；卡上再闪一句，避免只改数字无反馈（FINDINGS #36）。
	if _page == PAGE_BAG:
		_bag_page.show_detail(item_id)
	if _item_popup != null and _item_popup.visible:
		_item_popup.flash_note(message, true)


## 突破：交齐节点材料（服务器从行囊扣），不会失败；材料不够时服务器会写明差多少。
func _breakthrough(item_id: String) -> void:
	_busy = true
	var result := await _post("/api/v1/me/items/%s/breakthrough" % item_id.uri_encode())
	_busy = false
	if int(result.get("code", 0)) != 200:
		_toast.say(PlayerApi.error_message(result), false)
		return
	var done: Dictionary = result.get("broken", {})
	var parts: Array[String] = []
	for material in done.get("materials", []):
		parts.append("%s ×%d" % [BagModel.from_state(_state, _content, {}).item_name(str((material as Dictionary).get("itemSlug", ""))), int((material as Dictionary).get("count", 0))])
	_toast.say("突破成功：+%d 节点已通过，消耗 %s。可以继续强化了" % [int(done.get("level", 0)), "、".join(parts)])
	_apply_action_state(result)
	if _page == PAGE_BAG:
		_bag_page.show_detail(item_id)


func _equip_many(ids: Array) -> void:
	var worn := 0
	for id in ids:
		_busy = true
		var result := await _post("/api/v1/me/items/%s/equip" % str(id).uri_encode())
		_busy = false
		if int(result.get("code", 0)) != 200:
			_toast.say("穿戴到第 %d 件时失败：%s" % [worn + 1, PlayerApi.error_message(result)], false)
			break
		worn += 1
		_apply_action_state(result)
	if worn > 0:
		_toast.say("一键穿戴了 %d 件更强的装备" % worn)


## 分解（一件或多件）：一次请求 POST /me/items/decompose {itemIds}。服务器全部校验通过才分解（已穿戴 / 不是装备会整单拒绝）。
## 返回 {ok, gained}。
func _decompose_many(ids: Array) -> Dictionary:
	if ids.is_empty():
		return {"ok": false, "gained": 0}
	_busy = true
	var result := await _post("/api/v1/me/items/decompose", {"itemIds": ids})
	_busy = false
	if int(result.get("code", 0)) != 200:
		var error: Variant = result.get("error", {})
		if typeof(error) == TYPE_DICTIONARY and str((error as Dictionary).get("code", "")) == "EQUIPPED_CANNOT_DECOMPOSE":
			_toast.say("已穿戴的装备不能分解，请先脱下", false)
		else:
			_toast.say(PlayerApi.error_message(result), false)
		return {"ok": false, "gained": 0}
	var gained := int(result.get("gainedEssence", result.get("gainedEnhanceExp", 0)))
	_apply_action_state(result)
	_toast.say(("获得 炼器精粹 ×%s" % QKit.grouped(gained)) if result.has("gainedEssence") else ("分解了 %d 件装备，得到强化经验 %d" % [ids.size(), gained]))
	return {"ok": true, "gained": gained}


## 打开分解弹窗（一件都不选）。洞府满包领取若以后要客户端提示，从这里接到现有分解弹窗，不要另做领取界面。
func open_salvage() -> void:
	if _salvage == null:
		return
	_salvage.open(BagModel.from_state(_state, _content, _flags.seen if _flags != null else {}))


func salvage_dialog() -> SalvageDialog:
	return _salvage


## 兼容旧入口：切到背包并提示去点装备（洞府 L1 已改为场所内直接 enhance）。
## 真正的强化仍走 /api/v1/me/items/:id/enhance，不新做面板、不改公式。
func open_enhance_entry() -> void:
	if _page == PAGE_BATTLE and _battle_page.is_running():
		_toast.say("战斗进行中，打完再离开", false)
		return
	_show_page(PAGE_BAG)
	_toast.say_neutral("点一件装备进行强化")
	var target := ""
	if _cave_page != null:
		target = _cave_page.selected_enhance_id()
	if target.is_empty() or _bag_page.model.find(target).is_empty():
		target = EquipModel.worn_enhance_target(_bag_page.model)
	if not target.is_empty():
		_bag_page.show_detail(target)


## 分解弹窗确认后：调接口；成功了弹窗不关、换成新行囊（满包条该消失就消失）。
func _on_salvage_decompose(ids: Array) -> void:
	if _busy:
		return
	var done := await _decompose_many(ids)
	if _salvage.visible:
		_salvage.after_decompose(BagModel.from_state(_state, _content, _flags.seen if _flags != null else {}))
	if not bool(done.ok):
		_salvage.after_decompose(BagModel.from_state(_state, _content, _flags.seen if _flags != null else {}))


func _set_status(message: String) -> void:
	_toast.say(message, false, 6.0)


func _breakthrough_info() -> Dictionary:
	return _state.get("breakthrough", {}) if typeof(_state.get("breakthrough", null)) == TYPE_DICTIONARY else {}


func _realm_name(slug: String) -> String:
	for row in _content.get("realms", []):
		if typeof(row) == TYPE_DICTIONARY and str((row as Dictionary).get("slug", "")) == slug:
			return str((row as Dictionary).get("displayName", slug))
	return slug


func _stage_def(slug: String) -> Dictionary:
	for row in _content.get("stages", []):
		if typeof(row) == TYPE_DICTIONARY and str((row as Dictionary).get("slug", "")) == slug:
			return row
	return {}


## 服务器返回的掉落行不带品质，按内容里的物品定义补上（界面按品质上色）。
func _enrich_drops(rows: Variant) -> void:
	if typeof(rows) != TYPE_ARRAY:
		return
	for row in rows:
		if typeof(row) == TYPE_DICTIONARY and str((row as Dictionary).get("quality", "")).is_empty():
			var quality := str(_item_def(str((row as Dictionary).get("itemSlug", ""))).get("quality", ""))
			if not quality.is_empty():
				(row as Dictionary)["quality"] = quality


func _reward_name(slug: String) -> String:
	var item := _item_def(slug)
	if not item.is_empty():
		var item_name := str(item.get("displayName", ""))
		return item_name if not item_name.is_empty() else "名称缺失"
	var skill := _skill_def(slug)
	if not skill.is_empty():
		var skill_name := str(skill.get("displayName", ""))
		return skill_name if not skill_name.is_empty() else "名称缺失"
	return "名称缺失"


func _item_def(slug: String) -> Dictionary:
	for row in _content.get("items", []):
		if typeof(row) == TYPE_DICTIONARY and str((row as Dictionary).get("slug", "")) == slug:
			return row
	return {}


func _skill_name(slug: String) -> String:
	var definition := _skill_def(slug)
	if definition.is_empty():
		return "技能不存在"
	var name := str(definition.get("displayName", ""))
	return name if not name.is_empty() else "名称缺失"


func _skill_def(slug: String) -> Dictionary:
	for row in _content.get("skills", []):
		if typeof(row) == TYPE_DICTIONARY and str((row as Dictionary).get("slug", "")) == slug:
			return row
	return {}


# ───────── 迷雾秘境 ─────────

func _open_fog() -> void:
	_fog_open_epoch += 1
	var open_epoch := _fog_open_epoch
	var nav_epoch := _navigation_epoch
	var session := PlayerApi.token()
	_busy = true
	var prepared: bool = await _fog_page.prepare_open()
	if open_epoch != _fog_open_epoch: return
	if not prepared or nav_epoch != _navigation_epoch or session != PlayerApi.token():
		_busy = false
		return
	var result := await _get_fog()
	if open_epoch != _fog_open_epoch: return
	_busy = false
	if nav_epoch != _navigation_epoch or session != PlayerApi.token(): return
	if int(result.get("code", 0)) != 200 and not result.has("fog"):
		_toast.say_neutral("秘境暂不可用" + ("：" + PlayerApi.error_message(result) if not result.is_empty() else ""))
		return
	_fog_page.bind_fog(result)
	_show_page(PAGE_FOG)


func _get_fog() -> Dictionary:
	return await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/fog", {}, PlayerApi.token())


func _on_fog_battle(payload: Dictionary) -> void:
	_battle_page.open_session(payload, _state, _content)
	_show_page(PAGE_BATTLE)


func _on_fog_battle_finished(payload: Dictionary) -> void:
	if payload.has("fog"):
		_fog_page.bind_fog(payload)
	# 刷新总状态（掉落进背包）
	_refresh_state_soft()


func _refresh_state_soft() -> void:
	# 非阻塞刷新：有现成心跳则下次带上；这里尝试拉一次
	if _busy:
		return
	var state := await PlayerApi.fetch_state()
	if int(state.get("code", 0)) == 200 or state.has("playerId"):
		_apply_action_state({"state": state})

func _on_page_requested(page: String) -> void:
	if page == PAGE_FOG or page == "fog":
		await _open_fog()
		return
	_show_page(page)


func _ensure_fog_loaded() -> void:
	if _page != PAGE_FOG:
		return
	var result := await _get_fog()
	if result.has("fog") or int(result.get("code", 0)) == 200:
		_fog_page.bind_fog(result)


# Shared authoritative combat sessions (stage and fog).
func _on_timeline_start(slug: String) -> void:
	if not _battle_page.combat_id.is_empty():
		await _on_timeline_settle(_battle_page.combat_id, "complete")
		return
	_busy = true
	var result: Dictionary = _mock_timeline("stage", slug) if _mock else await PlayerApi.post_action("/api/v1/me/combat/start", {"source": "stage", "stageSlug": slug})
	_busy = false
	if not result.has("combatId"):
		_battle_page.show_submit_error(PlayerApi.error_message(result))
		return
	_battle_page.open_session(result, _state, _content)
	if typeof(result.get("result")) == TYPE_DICTIONARY:
		_present_timeline_result(result)

func _on_timeline_settle(id: String, mode: String) -> void:
	if _busy or id.is_empty():
		return
	_busy = true
	var response: Dictionary
	if _mock:
		response = _battle_page._session_data.duplicate(true)
		var battle: Dictionary = response.get("battle", {})
		if mode == "retreat":
			battle["win"] = false
			battle["reason"] = "retreat"
		response["result"] = {"battle": battle, "drops": []}
	else:
		response = await PlayerApi.post_action("/api/v1/me/combat/%s/finish" % id.uri_encode(), {"mode": mode})
	_busy = false
	if not response.has("result") or typeof(response.get("result")) != TYPE_DICTIONARY:
		_battle_page.show_submit_error(PlayerApi.error_message(response))
		return
	_present_timeline_result(response)
	if mode == "retreat":
		await _leave_timeline_battle()

func _present_timeline_result(session: Dictionary) -> void:
	var result: Dictionary = session.get("result", {})
	_enrich_drops(result.get("drops", []))
	if result.has("state"):
		_apply_action_state(result)
	if result.has("fog"):
		_fog_page.bind_fog(result)
	_battle_page.show_result(result, _reward_name)

func _leave_timeline_battle() -> void:
	if _busy:
		return
	var fog := _battle_page.source == "fog"
	var id := _battle_page.combat_id
	if not id.is_empty() and not _mock:
		_busy = true
		var ack := await PlayerApi.post_action("/api/v1/me/combat/%s/ack" % id.uri_encode(), {})
		_busy = false
		if int(ack.get("code", 0)) != 200:
			_toast.say_neutral("战斗结果已保存，返回后可继续查看")
	_battle_page.abort()
	_battle_page.combat_id = ""
	_show_page(PAGE_FOG if fog else PAGE_ADVENTURE)
	if fog:
		_refresh_state_soft()

func _recover_timeline_battle() -> void:
	if _mock or _page == PAGE_BATTLE or _busy or PlayerApi.token().is_empty():
		return
	_busy = true
	var response := await ApiClient.request_json(HTTPClient.METHOD_GET, "/api/v1/me/combat/pending", {}, PlayerApi.token())
	_busy = false
	if typeof(response.get("session")) != TYPE_DICTIONARY:
		return
	var session: Dictionary = response.session
	if CombatFlow.should_resume(session):
		_battle_page.open_session(session, _state, _content, true)
		_show_page(PAGE_BATTLE)
		return
	_battle_page.open_session(session, _state, _content, false)
	_show_page(PAGE_BATTLE)
	_present_timeline_result(session)

func _mock_timeline(battle_source: String, slug: String = "") -> Dictionary:
	var fixture: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://fixtures/combat_timeline.json"))
	fixture["source"] = battle_source
	fixture["target"] = {"source": battle_source, "stageSlug": slug}
	return fixture


func _retry_timeline_battle(slug: String) -> void:
	await _leave_timeline_battle()
	_open_battle(slug)
