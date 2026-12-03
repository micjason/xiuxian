extends GutTest
## 首局引导只决定文案和“进了哪一页算完成”，不改战斗。


func test_steps_follow_the_first_session() -> void:
	assert_eq(NewbieGuide.copy("cultivate").title, "修为会自己涨")
	assert_true(NewbieGuide.page_completes("cultivate", "adventure"))
	assert_false(NewbieGuide.page_completes("cultivate", "bag"))
	assert_true(NewbieGuide.page_completes("adventure", "battle"))
	assert_false(NewbieGuide.page_completes("adventure", "adventure"))
	assert_true(NewbieGuide.page_completes("report", "bag"))
	assert_false(NewbieGuide.page_completes("bag", "bag"), "背包这一步要玩家自己确认，打开背包不算做完")
	assert_true(NewbieGuide.page_completes("breakthrough", "breakthrough"))
	assert_true(NewbieGuide.page_completes("cave", "cave"))
	assert_false(NewbieGuide.page_completes("done", "cave"))


func test_breakthrough_hint_says_what_is_missing() -> void:
	assert_eq(NewbieGuide.breakthrough_extra({"breakthrough": {"requiredStage": {"name": "炼气一层", "cleared": false}, "cost": 10, "nextSlug": "lianqi_2"}, "cultivation": 99}), "先击败炼气一层。")
	assert_eq(NewbieGuide.breakthrough_extra({"breakthrough": {"requiredStage": {"name": "炼气一层", "cleared": true}, "cost": 100, "nextSlug": "lianqi_2"}, "cultivation": 40}), "修为还没攒够。")
	assert_eq(NewbieGuide.breakthrough_extra({"breakthrough": {"cost": 10, "nextSlug": "lianqi_2"}, "cultivation": 40}), "现在可以点中间的突破。")


func test_overlay_hides_when_the_guide_is_finished() -> void:
	var overlay := GuideOverlay.new()
	add_child_autofree(overlay)
	overlay.sync({"guide": {"status": "done", "step": "done"}}, false)
	assert_false(overlay.visible)
	overlay.sync({"guide": {"status": "active", "step": "cultivate", "completed": []}}, false)
	assert_true(overlay.visible)
	assert_eq(overlay.step(), "cultivate")
	assert_eq((overlay.find_child("GuideTitle", true, false) as Label).text, "修为会自己涨")
	overlay.sync({"guide": {"status": "active", "step": "cultivate"}}, true)
	assert_false(overlay.visible, "战斗、设置和登录时先让开")
	assert_eq(overlay.step(), "cultivate", "让开时仍记得当前步，回来还能继续")
