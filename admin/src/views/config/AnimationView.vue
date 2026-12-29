<template>
  <div class="page" :class="{ 'is-preview': mode === 'preview' }">
    <header class="toolbar">
      <h1>战斗预览</h1>
      <el-radio-group v-model="mode" class="modes">
        <el-radio-button value="organize">素材整理</el-radio-button>
        <el-radio-button value="preview">战斗预演</el-radio-button>
      </el-radio-group>
      <span v-if="characterName" class="who">当前角色：{{ characterName }}</span>
      <span class="spacer"></span>
      <el-button v-if="mode === 'organize'" size="small" :disabled="undoStack.length === 0" @click="undoLast">撤销 (Ctrl+Z)</el-button>
      <el-tag :type="dirty ? 'warning' : everSaved ? 'success' : 'info'" effect="plain">{{ statusText }}</el-tag>
      <el-button type="primary" :disabled="!dirty || saving || !loaded" :loading="saving" data-testid="save-draft" @click="saveDraft">保存草稿</el-button>
      <el-button :disabled="saving || !loaded" :loading="publishing" data-testid="publish-actors" @click="publishActors">发布到游戏</el-button>
    </header>

    <el-alert class="banner" type="info" :closable="false" show-icon :title="banner" />
    <el-alert v-if="saveError" class="banner" type="error" :closable="false" show-icon :title="saveError">
      <el-button type="primary" size="small" @click="saveDraft">重试保存</el-button>
    </el-alert>
    <el-alert
      v-if="loaded && mode === 'preview' && missingActions.length > 0"
      class="banner"
      type="warning"
      :closable="false"
      show-icon
      :title="`还少：${missingActions.join(' / ')}`"
      description="可以继续看不完整的预演，也可以回素材整理补指定。"
    />

    <div v-if="loadError" class="empty">
      <p>{{ loadError }}</p>
      <el-button type="primary" @click="loadDraft">重试</el-button>
    </div>

    <template v-else-if="loaded">
      <div v-show="mode === 'organize'" class="workspace">
        <aside v-show="mode === 'organize'" class="col library">
          <el-radio-group v-model="libraryTab" class="library-tabs" size="small">
            <el-radio-button value="character">角色</el-radio-button>
            <el-radio-button value="skill">技能</el-radio-button>
            <el-radio-button value="boss">BOSS</el-radio-button>
          </el-radio-group>
          <div class="library-scroll">
          <h2>素材列表</h2>
          <p v-if="visibleClips.length === 0" class="hint">这个分类还没有素材。</p>
          <div
            v-for="clip in visibleClips"
            :key="clip.id"
            class="clip-row"
            :class="{ on: clip.id === selectedClipId }"
            @click="selectClip(clip.id)"
          >
            <div class="clip-head">
              <template v-if="renamingClipId === clip.id">
                <el-input
                  v-model="renameDraft"
                  size="small"
                  maxlength="40"
                  @click.stop
                  @keydown.enter="commitRename(clip)"
                  @blur="commitRename(clip)"
                />
              </template>
              <strong v-else @dblclick.stop="startRename(clip)">{{ clip.name }}</strong>
              <span class="clip-ops">
                <button type="button" class="link-text" @click.stop="startRename(clip)">改名</button>
                <button type="button" class="danger-text" @click.stop="deleteClip(clip)">删除</button>
              </span>
            </div>
            <div class="clip-meta-row" @click.stop>
              <el-select :model-value="clipCategoryOf(clip)" size="small" style="width: 96px" @change="setClipCategory(clip, $event)">
                <el-option value="character" label="角色" />
                <el-option value="skill" label="技能" />
                <el-option value="boss" label="BOSS" />
              </el-select>
              <el-select :model-value="clip.facing ?? 'right'" size="small" style="width: 84px" @change="setClipFacing(clip, $event)">
                <el-option value="right" label="原图朝右" />
                <el-option value="left" label="原图朝左" />
              </el-select>
              <span>{{ clip.frames.length }} 帧</span>
            </div>
            <div class="role-tags">
              <button type="button" class="role" :class="{ on: clip.id === doc.characterClipId }" @click.stop="setCharacter(clip.id)">
                {{ clip.id === doc.characterClipId ? "当前角色" : "设为当前角色" }}
              </button>
              <button type="button" class="role" :class="{ on: clip.id === doc.opponentClipId }" @click.stop="setOpponent(clip.id)">
                {{ clip.id === doc.opponentClipId ? "演示对手" : "设为演示对手" }}
              </button>
            </div>
          </div>
          <h2>动作</h2>
          <button v-for="action in actionIds" :key="action" type="button" class="action-row" @click="previewAction(action)">
            <span>{{ actionLabel[action] }}</span>
            <em>{{ actionCount(action) }}</em>
          </button>
          </div>
        </aside>

        <section class="col-main">
          <el-button type="primary" class="upload-anchor" :disabled="uploadPhase === 'running'" data-testid="upload-open" @click="openUpload">上传素材</el-button>
          <div class="panel-title">
            <strong>画面检查（不是游戏屏幕）</strong>
            <div class="panel-tools">
              <el-radio-group v-model="checkBgTheme" size="small">
                <el-radio-button value="checker">棋盘格</el-radio-button>
                <el-radio-button value="grass">草地</el-radio-button>
                <el-radio-button value="dark">深色</el-radio-button>
              </el-radio-group>
              <el-switch v-model="onion" :disabled="visibleCount < 2" active-text="洋葱皮" />
              <el-switch v-model="addPreview" :disabled="!selectedClip || clipCategoryOf(selectedClip) !== 'skill'" active-text="叠加预览" data-testid="add-preview" />
            </div>
          </div>
          <div v-if="!selectedClip" class="empty">
            <p>还没有画面。上传一段视频或一组图片，抽出一格格画面，再指定哪些是待机、出招、受击。</p>
            <el-button type="primary" @click="openUpload">上传素材</el-button>
          </div>
          <template v-else>
            <canvas ref="checkCanvas" class="check" width="840" height="480" data-testid="check-canvas"></canvas>
            <p class="hint">快捷键：空格播放/暂停 · 左右方向键切帧 · 1-5 快速标动作 · H 隐藏/显示 · Ctrl+Z 撤销。{{ organizeStatus }}</p>
          </template>
        </section>

        <aside class="col frame-inspector">
          <h2>所选帧</h2>
          <p class="hint">{{ selectionText }}</p>
          <div class="inspector-block">
            <label class="field">所属动作</label>
            <el-select :model-value="selectionAction" :disabled="selectionCount === 0" @change="assignChoice">
              <el-option value="" label="未分配" />
              <el-option v-for="action in actionIds" :key="action" :value="action" :label="actionLabel[action]" />
            </el-select>
            <div class="quick">
              <el-button size="small" :disabled="selectionCount === 0" @click="assign('idle')">设为待机</el-button>
              <el-button size="small" :disabled="selectionCount === 0" @click="assign('attack')">设为出招</el-button>
              <el-button size="small" :disabled="selectionCount === 0" @click="assign('hit')">设为受击</el-button>
            </div>
            <el-button size="small" :disabled="selectionCount === 0" @click="assign(null)">取消分配</el-button>
          </div>
          <div class="inspector-block">
            <label class="field">帧时长</label>
            <div class="duration">
              <el-input-number :model-value="selectionDuration" :min="30" :max="400" :step="1" :disabled="selectionCount === 0" @change="setDuration" />
              <span>毫秒</span>
            </div>
            <p class="hint">时长和动作都会作用到当前选中的全部帧。范围 30 到 400。新抽出的帧是 83。</p>
          </div>
          <div class="inspector-block">
            <el-switch :model-value="selectionHidden" :disabled="selectionCount === 0" :active-text="selectionCount > 1 ? `隐藏所选 ${selectionCount} 帧` : '隐藏此帧'" @change="setHidden" />
            <p class="hint">隐藏后播放会跳过，帧还留在胶片上。</p>
            <el-button type="danger" plain size="small" :disabled="selectionCount === 0" @click="deleteSelectedFrames">删除所选帧</el-button>
            <p class="hint">从这套胶片里拿掉。保存草稿前可以撤销。</p>
          </div>
          <div class="timing">
            <p v-if="selectionCount === 0">当前没有选中帧。</p>
            <p v-else>{{ selectionSpanText }}播放需要 {{ formatPlayTime(selectionPlayMs) }}。</p>
            <p v-if="selectedClip">整套素材共 {{ selectedClip.frames.length }} 帧，播放需要 {{ formatPlayTime(clipPlayMs) }}。</p>
            <p v-else>还没有整套素材。</p>
          </div>
        </aside>
      </div>

      <div v-show="mode === 'preview'" class="preview-layout">
        <div v-if="doc.clips.length === 0" class="empty">
          <p>还不能预演。请先在「素材整理」里指定出招和受击。</p>
          <el-button type="primary" @click="mode = 'organize'">去素材整理</el-button>
        </div>
        <div v-else class="stage-center">
          <div class="phone" :class="{ bare: !showPhone }">
            <canvas
              ref="stageCanvas"
              width="1080"
              height="2340"
              data-testid="stage-canvas"
              :style="editAnchors && previewTab === 'strike' ? { cursor: 'crosshair' } : undefined"
              @pointerdown="onStagePointerDown"
              @pointermove="onStagePointerMove"
              @pointerup="onStagePointerUp"
              @pointercancel="onStagePointerUp"
            ></canvas>
          </div>
        </div>
        <aside class="preview-side">
          <div class="preview-subtabs">
            <el-radio-group v-model="previewTab" size="small">
              <el-radio-button value="strike">单招对拍</el-radio-button>
              <el-radio-button value="duel">完整对战</el-radio-button>
            </el-radio-group>
            <el-radio-group v-model="playbackSpeed" size="small">
              <el-radio-button :value="1">1x</el-radio-button>
              <el-radio-button :value="2">2x</el-radio-button>
              <el-radio-button :value="3">3x</el-radio-button>
            </el-radio-group>
          </div>

          <div class="stage-options">
            <el-select v-model="bgTheme" size="small" style="width: 112px">
              <el-option value="grass" label="背景：草地" />
              <el-option value="cave" label="背景：洞府" />
              <el-option value="dark" label="背景：纯灰" />
            </el-select>
            <el-switch v-model="soundMuted" active-text="静音" />
            <el-switch v-model="showPhone" active-text="手机框" />
            <el-switch v-model="showMockUi" active-text="模拟界面" />
            <el-switch v-if="previewTab === 'strike'" v-model="showMarks" active-text="标记" />
            <el-switch v-if="previewTab === 'strike'" v-model="editAnchors" active-text="编辑锚点" data-testid="edit-anchors" />
          </div>

          <template v-if="previewTab === 'strike'">
            <div class="profile-box">
              <div class="profile-head">
                <strong>独立档案绑定（每个角色/Boss/技能各自保存）</strong>
              </div>
              <div class="profile-row">
                <span>人物档位</span>
                <el-select filterable :model-value="doc.activeCharacterKey ?? 'player:default'" size="small" @change="onSelectCharacterProfile">
                  <el-option v-for="item in allCharacterOptions" :key="item.key" :label="item.name" :value="item.key" />
                </el-select>
                <el-button size="small" @click="createCustomProfile('character')">+ 新建</el-button>
              </div>
              <div class="profile-row">
                <span>Boss档位</span>
                <el-select filterable :model-value="doc.activeOpponentKey ?? ''" placeholder="选一只游戏怪物/Boss" size="small" @change="onSelectOpponentProfile">
                  <el-option v-for="item in allOpponentOptions" :key="item.key" :label="item.name" :value="item.key" />
                </el-select>
                <el-button size="small" @click="createCustomProfile('opponent')">+ 新建</el-button>
              </div>
              <div class="profile-row">
                <span>技能档位</span>
                <el-select filterable :model-value="doc.activeSkillKey ?? 'skill:basic'" size="small" @change="onSelectSkillProfile">
                  <el-option v-for="item in allSkillOptions" :key="item.key" :label="item.name" :value="item.key" />
                </el-select>
                <el-button size="small" @click="createCustomProfile('skill')">+ 新建</el-button>
              </div>
            </div>

            <div class="transport">
              <el-button @click="restartStrike">重新开始</el-button>
              <el-button :disabled="beatAtStart" @click="stepBeat(-1)">上一拍</el-button>
              <el-button type="primary" :disabled="doc.clips.length === 0" @click="strikePlaying = !strikePlaying">{{ strikePlaying ? "暂停" : "播放" }}</el-button>
              <el-button :disabled="beatAtEnd" @click="stepBeat(1)">下一拍</el-button>
              <el-switch v-model="strikeLoop" active-text="循环" />
            </div>
            <p class="hint">对齐到「{{ currentEventLabel }}」</p>
            <div class="actor-grid">
              <div>
                <p class="hint">人物画面素材</p>
                <el-select filterable :model-value="doc.characterClipId ?? ''" placeholder="选一套人物" @change="pickCharacter">
                  <el-option v-for="clip in characterChoices" :key="clip.id" :label="clip.name" :value="clip.id" />
                </el-select>
              </div>
              <div>
                <p class="hint">Boss 画面素材</p>
                <el-select filterable :model-value="doc.opponentClipId ?? ''" placeholder="选一只 Boss" @change="pickBoss">
                  <el-option v-for="clip in bossChoices" :key="clip.id" :label="clip.name" :value="clip.id" />
                </el-select>
              </div>
            </div>
            <div v-if="selectedCharacterClip || selectedOpponentClip" class="transform-box">
              <p class="hint">体型大小与站位。站在右边会自动转身朝左。</p>
              <div class="tune-grid body-tune">
                <span></span>
                <span class="tune-h">大小</span>
                <span class="tune-h">左右</span>
                <span class="tune-h">上下</span>
                <span class="tune-h">朝向</span>
                <template v-if="selectedCharacterClip">
                  <span>人物</span>
                  <el-input-number :model-value="selectedCharacterClip.scale ?? 1" :min="0.3" :max="3" :step="0.1" size="small" @change="setClipScale(selectedCharacterClip, $event)" />
                  <el-input-number :model-value="selectedCharacterClip.offsetX ?? 0" :min="-400" :max="400" :step="10" size="small" @change="setClipOffset(selectedCharacterClip, 'x', $event)" />
                  <el-input-number :model-value="selectedCharacterClip.offsetY ?? 0" :min="-400" :max="400" :step="10" size="small" @change="setClipOffset(selectedCharacterClip, 'y', $event)" />
                  <el-button size="small" @click="toggleClipFacing(selectedCharacterClip)">{{ (selectedCharacterClip.facing ?? 'right') === 'right' ? '朝右' : '朝左' }}</el-button>
                </template>
                <template v-if="selectedOpponentClip && selectedOpponentClip.id !== selectedCharacterClip?.id">
                  <span>对手</span>
                  <el-input-number :model-value="selectedOpponentClip.scale ?? 1" :min="0.3" :max="3" :step="0.1" size="small" @change="setClipScale(selectedOpponentClip, $event)" />
                  <el-input-number :model-value="selectedOpponentClip.offsetX ?? 0" :min="-400" :max="400" :step="10" size="small" @change="setClipOffset(selectedOpponentClip, 'x', $event)" />
                  <el-input-number :model-value="selectedOpponentClip.offsetY ?? 0" :min="-400" :max="400" :step="10" size="small" @change="setClipOffset(selectedOpponentClip, 'y', $event)" />
                  <el-button size="small" @click="toggleClipFacing(selectedOpponentClip)">{{ (selectedOpponentClip.facing ?? 'right') === 'right' ? '朝右' : '朝左' }}</el-button>
                </template>
              </div>
            </div>
            <div v-if="selectedCharacterClip || selectedOpponentClip" class="transform-box">
              <p class="hint">出手点：这一招从身上哪个地方飞出去。想从剑尖飞出，就把点挪到剑尖。</p>
              <p class="hint">命中点：打在对方身上的地方，爆开也在这里。可以选胸口、头顶或脚下。</p>
              <p class="hint">前、上按身高算。朝对手的方向是前，往头上是上。都不改的话，还是从原来的位置飞出，打在胸口。</p>
              <div class="tune-grid anchor-tune">
                <span></span>
                <span class="tune-h">部位</span>
                <span class="tune-h">前</span>
                <span class="tune-h">上</span>
                <template v-if="selectedCharacterClip">
                  <span>人物出手</span>
                  <span></span>
                  <el-input-number :model-value="anchorPercent('character', 'muzzle', 'forward')" :min="-150" :max="150" :step="1" size="small" @change="setAnchorPercent('character', 'muzzle', 'forward', $event)" />
                  <el-input-number :model-value="anchorPercent('character', 'muzzle', 'up')" :min="-50" :max="200" :step="1" size="small" @change="setAnchorPercent('character', 'muzzle', 'up', $event)" />
                  <span>人物命中</span>
                  <el-select :model-value="hitPreset('character')" placeholder="手改" size="small" @change="applyHitPreset('character', $event)">
                    <el-option value="chest" label="胸口" />
                    <el-option value="head" label="头顶" />
                    <el-option value="feet" label="脚下" />
                  </el-select>
                  <el-input-number :model-value="anchorPercent('character', 'hitPoint', 'forward')" :min="-150" :max="150" :step="1" size="small" @change="setAnchorPercent('character', 'hitPoint', 'forward', $event)" />
                  <el-input-number :model-value="anchorPercent('character', 'hitPoint', 'up')" :min="-50" :max="200" :step="1" size="small" @change="setAnchorPercent('character', 'hitPoint', 'up', $event)" />
                </template>
                <template v-if="selectedOpponentClip">
                  <span>对手出手</span>
                  <span></span>
                  <el-input-number :model-value="anchorPercent('opponent', 'muzzle', 'forward')" :min="-150" :max="150" :step="1" size="small" @change="setAnchorPercent('opponent', 'muzzle', 'forward', $event)" />
                  <el-input-number :model-value="anchorPercent('opponent', 'muzzle', 'up')" :min="-50" :max="200" :step="1" size="small" @change="setAnchorPercent('opponent', 'muzzle', 'up', $event)" />
                  <span>对手命中</span>
                  <el-select :model-value="hitPreset('opponent')" placeholder="手改" size="small" @change="applyHitPreset('opponent', $event)">
                    <el-option value="chest" label="胸口" />
                    <el-option value="head" label="头顶" />
                    <el-option value="feet" label="脚下" />
                  </el-select>
                  <el-input-number :model-value="anchorPercent('opponent', 'hitPoint', 'forward')" :min="-150" :max="150" :step="1" size="small" @change="setAnchorPercent('opponent', 'hitPoint', 'forward', $event)" />
                  <el-input-number :model-value="anchorPercent('opponent', 'hitPoint', 'up')" :min="-50" :max="200" :step="1" size="small" @change="setAnchorPercent('opponent', 'hitPoint', 'up', $event)" />
                </template>
              </div>
              <el-button class="tune-reset" size="small" @click="resetAnchors">恢复默认</el-button>
            </div>
            <div>
              <p class="hint">技能特效与投放方式</p>
              <el-select filterable :model-value="doc.skillClipId ?? ''" placeholder="选一套技能" @change="pickSkill">
                <el-option v-for="clip in skillChoices" :key="clip.id" :label="clip.name" :value="clip.id" />
              </el-select>
              <div v-if="selectedSkillClip" class="skill-delivery">
                <el-select :model-value="selectedSkillClip.deliveryType ?? 'straight'" size="small" @change="setSkillDelivery(selectedSkillClip, $event)">
                  <el-option v-for="(label, key) in deliveryLabels" :key="key" :value="key" :label="label" />
                </el-select>
                <div v-if="(selectedSkillClip.deliveryType ?? 'straight') === 'arc'" class="duration">
                  <span>弧度</span>
                  <el-input-number :model-value="selectedSkillClip.arcHeight ?? 120" :min="0" :max="400" :step="20" size="small" @change="setSkillArc(selectedSkillClip, $event)" />
                </div>
                <div v-if="(selectedSkillClip.deliveryType ?? 'straight') === 'straight' || selectedSkillClip.deliveryType === 'arc'" class="duration">
                  <span>飞行毫秒</span>
                  <el-input-number :model-value="selectedSkillClip.flightMs ?? 330" :min="80" :max="3000" :step="30" size="small" @change="setSkillFlightMs(selectedSkillClip, $event)" />
                </div>
                <div class="duration">
                  <span>飞出物大小</span>
                  <el-input-number :model-value="selectedSkillClip.projectileSize ?? 140" :min="20" :max="600" :step="10" size="small" @change="setSkillSize(selectedSkillClip, 'projectileSize', $event)" />
                </div>
                <div class="duration">
                  <span>爆开大小</span>
                  <el-input-number :model-value="selectedSkillClip.impactSize ?? 180" :min="20" :max="600" :step="10" size="small" @change="setSkillSize(selectedSkillClip, 'impactSize', $event)" />
                </div>
                <el-switch :model-value="selectedSkillClip.blendMode === 'add'" active-text="叠加发光" data-testid="blend-add" @change="setSkillBlend(selectedSkillClip, Boolean($event))" />
                <el-switch :model-value="selectedSkillClip.rotateToDirection === true" active-text="朝向运动方向" data-testid="rotate-fx" @change="setSkillRotate(selectedSkillClip, Boolean($event))" />
              </div>
            </div>

            <div class="hitfeel-box">
              <div class="profile-head">
                <strong>打击感与音效（仅作用于当前技能档）</strong>
                <el-switch :model-value="currentHitFeel.hitFlash" size="small" active-text="受击闪白" @change="updateHitFeel('hitFlash', Boolean($event))" />
              </div>
              <div class="hitfeel-grid">
                <label>
                  <span>顿帧(毫秒)</span>
                  <el-input-number :model-value="currentHitFeel.hitstopMs" :min="0" :max="300" :step="10" size="small" @change="updateHitFeel('hitstopMs', $event ?? 0)" />
                </label>
                <label>
                  <span>震屏强度</span>
                  <el-input-number :model-value="currentHitFeel.shakeIntensity" :min="0" :max="40" :step="2" size="small" @change="updateHitFeel('shakeIntensity', $event ?? 0)" />
                </label>
                <label>
                  <span>震屏时长</span>
                  <el-input-number :model-value="currentHitFeel.shakeDurationMs" :min="0" :max="500" :step="20" size="small" @change="updateHitFeel('shakeDurationMs', $event ?? 180)" />
                </label>
              </div>
              <div class="sfx-row">
                <span>出招音效</span>
                <el-select :model-value="currentHitFeel.castSfx" size="small" @change="updateHitFeel('castSfx', $event)">
                  <el-option v-for="(label, key) in sfxLabels" :key="key" :value="key" :label="label" />
                </el-select>
                <el-button size="small" :disabled="currentHitFeel.castSfx === 'none'" @click="testSfx(currentHitFeel.castSfx)">试听</el-button>
              </div>
              <div class="sfx-row">
                <span>命中音效</span>
                <el-select :model-value="currentHitFeel.hitSfx" size="small" @change="updateHitFeel('hitSfx', $event)">
                  <el-option v-for="(label, key) in sfxLabels" :key="key" :value="key" :label="label" />
                </el-select>
                <el-button size="small" :disabled="currentHitFeel.hitSfx === 'none'" @click="testSfx(currentHitFeel.hitSfx)">试听</el-button>
              </div>
            </div>
            <div>
              <p class="hint">谁出招</p>
              <el-radio-group v-model="doc.attackerSide" class="stack">
                <el-radio value="left">左边打右边</el-radio>
                <el-radio value="right">右边打左边</el-radio>
              </el-radio-group>
            </div>
            <div>
              <p class="hint">{{ characterPlace }}</p>
              <el-radio-group v-model="doc.characterSide" class="stack">
                <el-radio value="left">当前角色站左</el-radio>
                <el-radio value="right">当前角色站右</el-radio>
              </el-radio-group>
            </div>
            <div>
              <p class="hint">演示数字</p>
              <el-input v-model="doc.demoNumber" maxlength="8" data-testid="demo-number" />
              <p class="hint">{{ opponentPlace }}</p>
            </div>
            <div class="ready-inline">
              <p v-for="item in readiness" :key="item.label" class="ready">
                <span>{{ item.label }}</span>
                <em :class="{ lack: item.lack }">{{ item.text }}</em>
              </p>
            </div>
            <button
              v-for="event in plan.events"
              :key="event.id"
              type="button"
              class="event-row"
              :class="{ on: event.id === selectedEvent }"
              @click="jumpTo(event.id)"
            >
              <span>{{ event.label }}</span>
              <em v-if="event.skipped">无素材，将跳过</em>
            </button>
            <div class="align">
              <p>{{ alignText }}</p>
              <template v-if="selectedEvent === 'projectile' || selectedEvent === 'hit'">
                <div class="duration">
                  <span>对齐到出招第</span>
                  <el-input-number :model-value="alignFrame" :min="1" :max="MAX_CLIP_FRAMES" :step="1" @change="setAlignFrame" />
                  <span>帧</span>
                </div>
                <el-button v-if="selectedEvent === 'hit'" size="small" @click="toggleHitMode">
                  {{ doc.hitMode === "projectileArrive" ? "改成对齐到出招某一帧" : "改成对齐到飞出物到达对方" }}
                </el-button>
              </template>
              <div v-else-if="offsetEvent" class="duration">
                <span>相对命中</span>
                <el-input-number :model-value="offsetValue" :min="-60000" :max="60000" :step="10" @change="setOffset" />
                <span>毫秒</span>
              </div>
            </div>
            <div class="timeline" data-testid="strike-timeline">
              <div class="band">
                <span>攻击方</span>
                <div ref="timeTrack" class="track" @pointerdown="scrub">
                  <button
                    v-for="(block, index) in attackerBands"
                    :key="`a-${index}`"
                    type="button"
                    class="block"
                    :class="block.tone"
                    :style="bandStyle(block)"
                    @pointerdown.stop="block.tone === 'attack' ? beginDrag('attackStart', $event) : undefined"
                  >
                    {{ block.label }}
                  </button>
                  <i class="head" :style="{ left: headLeft }"></i>
                </div>
              </div>
              <div class="band">
                <span>受击方</span>
                <div class="track">
                  <button v-for="(block, index) in defenderBands" :key="`d-${index}`" type="button" class="block" :class="block.tone" :style="bandStyle(block)">
                    {{ block.label }}
                  </button>
                  <i class="head" :style="{ left: headLeft }"></i>
                </div>
              </div>
              <div class="markers">
                <button
                  v-for="event in markerEvents"
                  :key="event.id"
                  type="button"
                  class="marker"
                  :class="{ skip: event.skipped, on: event.id === selectedEvent }"
                  :style="{ left: markerLeft(event.timeMs) }"
                  @pointerdown.stop="beginDrag(event.id, $event)"
                  @click.stop="jumpTo(event.id)"
                >
                  {{ markerWord(event.id) }}
                </button>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="transport">
              <el-button type="primary" @click="startDuel">{{ duelPlaying ? "重新开打" : "开始对战" }}</el-button>
              <el-button @click="duelPlaying = !duelPlaying">{{ duelPlaying ? "暂停" : "继续" }}</el-button>
              <el-switch v-model="duelLoop" active-text="循环" />
            </div>
            <p class="hint">进度：{{ Math.round(duelPlayhead / 100) / 10 }}s / {{ Math.round(duelTimeline.durationMs / 100) / 10 }}s · 预计胜方：{{ duelTimeline.winner === "left" ? duelLeft.name : duelRight.name }}</p>
            <el-slider v-model="duelPlayhead" :min="0" :max="Math.max(duelTimeline.durationMs, 1)" :show-tooltip="false" @input="duelPlaying = false" />

            <div class="duel-card">
              <strong>左方（我方主角）</strong>
              <div class="duel-row">
                <span>档案</span>
                <el-select filterable :model-value="duelLeft.actorKey ?? ''" placeholder="选人物档位" size="small" @change="pickDuelActor('left', $event)">
                  <el-option v-for="item in allCharacterOptions" :key="item.key" :label="item.name" :value="item.key" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>画面</span>
                <el-select filterable :model-value="duelLeft.clipId ?? ''" size="small" @change="duelLeft.clipId = $event || null">
                  <el-option v-for="clip in characterChoices" :key="clip.id" :label="clip.name" :value="clip.id" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>血量 / 攻击</span>
                <el-input-number v-model="duelLeft.maxHp" :min="100" :max="999999" :step="100" size="small" />
                <el-input-number v-model="duelLeft.attackPower" :min="10" :max="99999" :step="20" size="small" />
              </div>
              <div class="duel-row">
                <span>出手间隔(毫秒)</span>
                <el-input-number v-model="duelLeft.intervalMs" :min="500" :max="5000" :step="100" size="small" />
              </div>
              <div class="duel-row">
                <span>普攻档位</span>
                <el-select filterable :model-value="duelLeft.skills[0]?.skillKey ?? ''" placeholder="选技能档" size="small" @change="pickDuelSkill('left', 0, $event)">
                  <el-option v-for="sk in allSkillOptions" :key="sk.key" :label="sk.name" :value="sk.key" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>大招(每3回合)</span>
                <el-select filterable clearable :model-value="duelLeft.skills[1]?.skillKey ?? ''" placeholder="不带大招" size="small" @change="pickDuelSkill('left', 1, $event)">
                  <el-option v-for="sk in allSkillOptions" :key="sk.key" :label="sk.name" :value="sk.key" />
                </el-select>
              </div>
            </div>

            <div class="duel-card">
              <strong>右方（演示 Boss）</strong>
              <div class="duel-row">
                <span>档案</span>
                <el-select filterable :model-value="duelRight.actorKey ?? ''" placeholder="选 Boss 档位" size="small" @change="pickDuelActor('right', $event)">
                  <el-option v-for="item in allOpponentOptions" :key="item.key" :label="item.name" :value="item.key" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>画面</span>
                <el-select filterable :model-value="duelRight.clipId ?? ''" size="small" @change="duelRight.clipId = $event || null">
                  <el-option v-for="clip in bossChoices" :key="clip.id" :label="clip.name" :value="clip.id" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>血量 / 攻击</span>
                <el-input-number v-model="duelRight.maxHp" :min="100" :max="999999" :step="100" size="small" />
                <el-input-number v-model="duelRight.attackPower" :min="10" :max="99999" :step="20" size="small" />
              </div>
              <div class="duel-row">
                <span>出手间隔(毫秒)</span>
                <el-input-number v-model="duelRight.intervalMs" :min="500" :max="5000" :step="100" size="small" />
              </div>
              <div class="duel-row">
                <span>普攻档位</span>
                <el-select filterable :model-value="duelRight.skills[0]?.skillKey ?? ''" placeholder="选技能档" size="small" @change="pickDuelSkill('right', 0, $event)">
                  <el-option v-for="sk in allSkillOptions" :key="sk.key" :label="sk.name" :value="sk.key" />
                </el-select>
              </div>
              <div class="duel-row">
                <span>大招(每3回合)</span>
                <el-select filterable clearable :model-value="duelRight.skills[1]?.skillKey ?? ''" placeholder="不带大招" size="small" @change="pickDuelSkill('right', 1, $event)">
                  <el-option v-for="sk in allSkillOptions" :key="sk.key" :label="sk.name" :value="sk.key" />
                </el-select>
              </div>
            </div>

            <div class="duel-log">
              <strong>实时战报</strong>
              <div class="duel-log-list">
                <p
                  v-for="ev in duelTimeline.events"
                  :key="ev.id"
                  :class="{ past: duelPlayhead >= ev.hitMs, active: duelPlayhead >= ev.attackStartMs && duelPlayhead < ev.numberEndMs }"
                >
                  <span>[{{ (ev.attackStartMs / 1000).toFixed(1) }}s]</span>
                  <em>{{ ev.attackerSide === "left" ? duelLeft.name : duelRight.name }}</em>
                  释放「{{ ev.skillName }}」{{ ev.isHeal ? `恢复 ${ev.amount}` : `造成 ${ev.amount} 伤害` }}
                </p>
              </div>
            </div>
          </template>
        </aside>
      </div>

      <footer v-show="mode === 'organize'" class="dock">
        <div class="transport">
          <el-button :disabled="atStart" @click="step(-1)">上一帧</el-button>
          <el-button type="primary" :disabled="playable.length === 0" @click="togglePlay">{{ playing ? "暂停" : "播放" }}</el-button>
          <el-button :disabled="selectionCount === 0" @click="playSelection">播放选中</el-button>
          <el-button :disabled="atEnd" @click="step(1)">下一帧</el-button>
          <el-slider v-model="slider" class="slider" :min="0" :max="sliderMax" :show-tooltip="false" :disabled="playable.length === 0" @input="onSlide" />
          <el-switch v-model="loop" active-text="循环" />
          <span class="hint">{{ organizeStatus }}</span>
        </div>
        <div v-if="selectedClip" class="batch">
          <span class="hint">已选 {{ selectionCount }} 帧。单击选择，按住 Shift 再点另一帧则选中中间整段。</span>
          <el-button size="small" @click="selectAll">全选</el-button>
          <el-button size="small" @click="selectUnassigned">选中未分配</el-button>
          <el-button size="small" :disabled="selectionCount === 0" @click="clearSelection">取消选择</el-button>
          <el-button v-for="action in actionIds" :key="action" size="small" :disabled="selectionCount === 0" @click="assign(action)">
            把所选设为{{ actionLabel[action] }}
          </el-button>
          <el-button size="small" :disabled="selectionCount === 0" @click="assign(null)">取消分配</el-button>
          <el-button size="small" :disabled="selectionCount === 0" @click="setHidden(true)">隐藏所选</el-button>
          <el-button size="small" :disabled="selectionCount === 0" @click="setHidden(false)">显示所选</el-button>
        </div>
        <div v-if="selectedClip" ref="filmStrip" class="film">
          <button
            v-for="(frame, index) in selectedClip.frames"
            :key="frame.id"
            type="button"
            class="cell"
            :class="{ on: frame.id === shownFrame?.id, picked: selectedFrameIds.includes(frame.id), hidden: frame.hidden }"
            @pointerdown="onFramePointerDown(index, $event)"
            @pointerenter="onFramePointerEnter(index)"
          >
            <img v-if="thumbs[frame.id]" :src="thumbs[frame.id]" alt="" />
            <span class="idx">{{ index + 1 }}</span>
            <em v-if="frame.hidden">隐藏</em>
            <em v-else-if="frame.action" :class="`tone-${frame.action}`">{{ actionLabel[frame.action] }}</em>
            <em v-else>未分配</em>
          </button>
        </div>
      </footer>

    </template>

    <el-dialog v-model="uploadOpen" title="上传素材" width="460px" :close-on-click-modal="false" :before-close="onUploadBeforeClose">
      <input ref="fileInput" class="file" type="file" accept="image/png,video/mp4,video/webm,video/quicktime,.png,.mp4,.webm,.mov" multiple @change="onPick" />
      <template v-if="uploadPhase === 'pick'">
        <el-button @click="fileInput?.click()">选择文件</el-button>
        <el-radio-group v-if="selectedClip" v-model="uploadMode" class="upload-mode">
          <el-radio value="append">追加</el-radio>
          <el-radio value="replace">覆盖现有</el-radio>
        </el-radio-group>
        <p v-else class="hint">还没有选中的素材，这次会新建一套。</p>
        <p class="hint">视频不超过 12 秒，或一组 PNG。一次不要又传视频又传图片。追加接在后面；覆盖现有会换掉这一套的帧和动作标注。</p>
        <p v-if="uploadFiles.length">已选 {{ uploadFiles.length }} 个：{{ uploadNames }}</p>
      </template>
      <template v-else-if="uploadPhase === 'running'">
        <p>正在处理：{{ uploadStep }} {{ uploadPercent }}%</p>
        <el-progress :percentage="uploadPercent" />
        <p class="hint">步骤：上传 → 抽帧 → 完成</p>
      </template>
      <template v-else>
        <p>{{ uploadError }}</p>
        <el-button type="primary" @click="startUpload">重试</el-button>
        <el-button @click="repick">换一个文件</el-button>
      </template>
      <template #footer>
        <el-button @click="cancelUpload">取消</el-button>
        <el-button type="primary" :disabled="uploadFiles.length === 0 || uploadPhase === 'running'" @click="startUpload">开始处理</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="leaveOpen" title="还有没保存的更改" width="460px" :close-on-click-modal="false" @close="onLeaveDialogClose">
      <p>离开会丢掉还没保存的素材、顺序、隐藏、帧时长、动作分配和这一击的对齐。已经保存的草稿还在。</p>
      <template #footer>
        <el-button @click="chooseLeave('stay')">继续编辑</el-button>
        <el-button type="danger" plain @click="chooseLeave('discard')">离开并丢弃更改</el-button>
        <el-button type="primary" @click="chooseLeave('save')">先保存草稿</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { api, ApiError, getToken } from "../../api";
import { useDirtyGuard } from "../../composables/dirty";
import type { LeaveChoice } from "../../composables/tabs";
import {
  ACTION_IDS,
  ACTION_LABEL,
  DELIVERY_TYPE_LABEL,
  SFX_PRESET_LABEL,
  alignLabel,
  anchorStagePoint,
  bands,
  clipById,
  defaultHitFeel,
  emptyDocument,
  moveEvent,
  poseAt,
  projectileAngle,
  projectilePoint,
  projectileProgress,
  resolveHitPoint,
  resolveMuzzle,
  resolveSkillVisual,
  resolveStrike,
  shouldMirrorClip,
  visibleActionFrames,
  type ActionId,
  type ActorProfile,
  type AnchorPoint,
  type BandBlock,
  type BattlePreviewDocument,
  type BlendMode,
  type ClipCategory,
  type DeliveryType,
  type HitFeelConfig,
  type PreviewClip,
  type PreviewFrame,
  type SfxPreset,
  type Side,
  type StrikeEventId,
} from "../../battle-preview/strike";
import { duelPoseAt, simulateDuel, type DuelFighterConfig, type DuelPose, type DuelTimeline } from "../../battle-preview/duel";
import { playSfx } from "../../battle-preview/sfx";
import {
  emptyCatalog,
  switchActorProfile,
  switchSkillProfile,
  syncActiveActorToProfiles,
  syncActiveSkillToProfiles,
  type CatalogActor,
  type CatalogSkill,
  type PreviewCatalog,
} from "../../battle-preview/profiles";

const STAGE_W = 1080;
const STAGE_H = 2340;
const FEET_Y = 1280;
const DISPLAY_H = 280;
const FEET_X: Record<Side, number> = { left: Math.round(STAGE_W * 0.23), right: Math.round(STAGE_W * 0.77) };

const mode = ref<"organize" | "preview">("organize");
const previewTab = ref<"strike" | "duel">("strike");
const playbackSpeed = ref<1 | 2 | 3>(1);
const soundMuted = ref(false);
const showMockUi = ref(false);
const bgTheme = ref<"grass" | "cave" | "dark">("grass");
const checkBgTheme = ref<"checker" | "grass" | "dark">("checker");
const catalog = ref<PreviewCatalog>(emptyCatalog());
const undoStack = ref<string[]>([]);
const renamingClipId = ref<string | null>(null);
const renameDraft = ref("");
const doc = ref<BattlePreviewDocument>(emptyDocument());
const savedRaw = ref(JSON.stringify(emptyDocument()));
const everSaved = ref(false);
const loaded = ref(false);
const loadError = ref("");
const saving = ref(false);
const publishing = ref(false);
const saveError = ref("");
const selectedClipId = ref("");
const libraryTab = ref<ClipCategory>("character");
const selectedFrameIds = ref<string[]>([]);
const anchorIndex = ref<number | null>(null);
const loopAction = ref<ActionId | null>(null);
const loop = ref(false);
const selectionPlayback = ref(false);
const selectionCursor = ref(0);
const selectionPlaylist = ref<PreviewFrame[]>([]);
const filmStrip = ref<HTMLElement | null>(null);
const playing = ref(false);
const onion = ref(false);
const addPreview = ref(false);
const editAnchors = ref(false);
const slider = ref(0);
const pinnedHiddenId = ref<string | null>(null);
const showPhone = ref(true);
const showMarks = ref(false);
const strikePlaying = ref(false);
const strikeLoop = ref(true);
const playhead = ref(0);
const selectedEvent = ref<StrikeEventId>("hit");
const MAX_CLIP_FRAMES = 900;
const uploadOpen = ref(false);
const uploadPhase = ref<"pick" | "running" | "failed">("pick");
const uploadMode = ref<"append" | "replace">("append");
const uploadFiles = ref<File[]>([]);
const uploadStep = ref("上传");
const uploadPercent = ref(0);
const uploadError = ref("");
const leaveOpen = ref(false);
const thumbs = reactive<Record<string, string>>({});
const fileInput = ref<HTMLInputElement | null>(null);
const checkCanvas = ref<HTMLCanvasElement | null>(null);
const stageCanvas = ref<HTMLCanvasElement | null>(null);
const timeTrack = ref<HTMLElement | null>(null);
const images = new Map<string, HTMLImageElement>();
const battleBg = new Image();
let bgReady = false;
battleBg.onload = () => {
  bgReady = true;
};
battleBg.src = "/art/bg_battle_heifeng.webp";

let uploadXhr: XMLHttpRequest | null = null;
let raf = 0;
let lastTick = 0;
let organizeElapsed = 0;
let ranging = false;
let leaveResolver: ((choice: LeaveChoice) => void) | null = null;

const deliveryLabels = DELIVERY_TYPE_LABEL;
const sfxLabels = SFX_PRESET_LABEL;
const actionIds = ACTION_IDS;
const actionLabel = ACTION_LABEL;

const allCharacterOptions = computed<CatalogActor[]>(() => {
  const map = new Map<string, CatalogActor>();
  for (const item of catalog.value.characters) map.set(item.key, item);
  for (const [key, prof] of Object.entries(doc.value.actorProfiles ?? {})) {
    if (!map.has(key) && (key.startsWith("custom_char:") || key.startsWith("player:") || key.startsWith("realm:"))) {
      map.set(key, { key, name: prof.label || key, group: "自定义人物", hp: 1200, attack: 180, intervalMs: 1400 });
    }
  }
  return [...map.values()];
});

const allOpponentOptions = computed<CatalogActor[]>(() => {
  const map = new Map<string, CatalogActor>();
  for (const item of catalog.value.opponents) map.set(item.key, item);
  for (const [key, prof] of Object.entries(doc.value.actorProfiles ?? {})) {
    if (!map.has(key) && (key.startsWith("custom_boss:") || key.startsWith("boss:") || key.startsWith("monster:") || key.startsWith("puppet:"))) {
      map.set(key, { key, name: prof.label || key, group: "自定义Boss", hp: 1800, attack: 140, intervalMs: 1800 });
    }
  }
  return [...map.values()];
});

const allSkillOptions = computed<CatalogSkill[]>(() => {
  const map = new Map<string, CatalogSkill>();
  for (const item of catalog.value.skills) map.set(item.key, item);
  for (const [key, prof] of Object.entries(doc.value.skillProfiles ?? {})) {
    if (!map.has(key)) {
      map.set(key, { key, name: prof.label || key, group: "自定义技能", multiplier: 1.5, fxType: "slash", castMode: "auto" });
    }
  }
  return [...map.values()];
});

const currentHitFeel = computed<HitFeelConfig>(() => ({
  ...defaultHitFeel(),
  ...(doc.value.hitFeel ?? {}),
}));

const duelPlaying = ref(false);
const duelLoop = ref(false);
const duelPlayhead = ref(0);
const duelLeft = reactive<DuelFighterConfig>({
  name: "我方弟子",
  actorKey: "player:default",
  clipId: null,
  maxHp: 1200,
  attackPower: 180,
  intervalMs: 1400,
  skills: [
    { id: "left_basic", name: "普攻", skillKey: "skill:basic", skillClipId: null, multiplier: 1, cooldownTurns: 0 },
    { id: "left_ult", name: "绝技", skillKey: null, skillClipId: null, multiplier: 2.2, cooldownTurns: 3 },
  ],
});
const duelRight = reactive<DuelFighterConfig>({
  name: "妖兽 Boss",
  actorKey: null,
  clipId: null,
  maxHp: 1800,
  attackPower: 140,
  intervalMs: 1900,
  skills: [
    { id: "right_basic", name: "普攻", skillKey: "skill:basic", skillClipId: null, multiplier: 1, cooldownTurns: 0 },
    { id: "right_ult", name: "妖术", skillKey: null, skillClipId: null, multiplier: 1.8, cooldownTurns: 3 },
  ],
});
const duelTimeline = computed<DuelTimeline>(() => simulateDuel(doc.value, duelLeft, duelRight));
const dirty = computed(() => loaded.value && JSON.stringify(doc.value) !== savedRaw.value);
const statusText = computed(() => {
  if (saving.value) return "正在保存";
  if (!everSaved.value && !dirty.value) return "尚未保存过草稿";
  if (dirty.value) return everSaved.value ? "有未保存的更改" : "尚未保存过草稿";
  return "草稿已保存";
});
const banner = computed(() => {
  const base = "草稿只在后台看。点「发布到游戏」后，正式战斗才按内容版本里的演员播放。";
  return mode.value === "preview" ? `${base}演示数字只看位置和出现时机，不是真实伤害。` : `${base}隐藏不会删掉这一帧，还可以再显示。`;
});
const selectedClip = computed(() => doc.value.clips.find((clip) => clip.id === selectedClipId.value) ?? null);
const visibleClips = computed(() => doc.value.clips.filter((clip) => clipCategoryOf(clip) === libraryTab.value));
const selectedCharacterClip = computed(() => clipById(doc.value, doc.value.characterClipId));
const selectedOpponentClip = computed(() => clipById(doc.value, doc.value.opponentClipId));
const selectedSkillClip = computed(() => clipById(doc.value, doc.value.skillClipId));
const characterName = computed(() => clipById(doc.value, doc.value.characterClipId)?.name ?? "");

function clipCategoryOf(clip: PreviewClip): ClipCategory {
  if (clip.category) return clip.category;
  if (clip.name.startsWith("Boss·")) return "boss";
  if (clip.name.startsWith("技能·") || clip.frames.some((frame) => frame.action === "projectile" || frame.action === "impact")) {
    return "skill";
  }
  return "character";
}

const characterChoices = computed(() =>
  doc.value.clips.filter((clip) => {
    const cat = clipCategoryOf(clip);
    return cat === "character" || (cat !== "skill" && clip.frames.some((frame) => frame.action === "idle" || frame.action === "attack"));
  }),
);
const bossChoices = computed(() =>
  doc.value.clips.filter((clip) => {
    const cat = clipCategoryOf(clip);
    return cat === "boss" || cat === "character";
  }),
);
const skillChoices = computed(() =>
  doc.value.clips.filter(
    (clip) => clipCategoryOf(clip) === "skill" || clip.frames.some((frame) => frame.action === "projectile" || frame.action === "impact"),
  ),
);
const playable = computed(() => {
  const clip = selectedClip.value;
  if (!clip) return [] as { frame: PreviewFrame; index: number }[];
  return clip.frames
    .map((frame, index) => ({ frame, index }))
    .filter((item) => !item.frame.hidden && (loopAction.value == null || item.frame.action === loopAction.value));
});
const sliderMax = computed(() => Math.max(0, playable.value.length - 1));
const selectionSequence = computed(() => {
  const clip = selectedClip.value;
  if (!clip) return [] as PreviewFrame[];
  const ids = new Set(selectedFrameIds.value);
  return clip.frames.filter((frame) => ids.has(frame.id));
});
const shownFrame = computed(() => {
  const clip = selectedClip.value;
  if (!clip) return null;
  if (selectionPlayback.value && selectionPlaylist.value.length > 0) {
    const frames = selectionPlaylist.value;
    return frames[Math.min(selectionCursor.value, frames.length - 1)] ?? null;
  }
  if (pinnedHiddenId.value) return clip.frames.find((frame) => frame.id === pinnedHiddenId.value) ?? null;
  return playable.value[Math.min(slider.value, sliderMax.value)]?.frame ?? null;
});
const shownPosition = computed(() => {
  const clip = selectedClip.value;
  const frame = shownFrame.value;
  if (!clip || !frame) return 0;
  return clip.frames.findIndex((item) => item.id === frame.id) + 1;
});
const visibleCount = computed(() => selectedClip.value?.frames.filter((frame) => !frame.hidden).length ?? 0);
const shownClipIndex = computed(() => {
  const clip = selectedClip.value;
  const frame = shownFrame.value;
  if (!clip || !frame) return -1;
  return clip.frames.findIndex((item) => item.id === frame.id);
});
const atStart = computed(() => shownClipIndex.value <= 0);
const atEnd = computed(() => {
  const total = selectedClip.value?.frames.length ?? 0;
  return total === 0 || shownClipIndex.value < 0 || shownClipIndex.value >= total - 1;
});
const organizeStatus = computed(() => {
  if (!selectedClip.value) return "还没有画面";
  if (!shownFrame.value) return "还没有可播放的帧";
  if (selectionPlayback.value) return `选中的 ${selectionPlaylist.value.length} 帧 · 第 ${shownPosition.value} 帧`;
  const loopText = loopAction.value ? `正在循环预览「${ACTION_LABEL[loopAction.value]}」` : "整条胶片";
  return `${loopText} · 第 ${shownPosition.value} 帧`;
});
const plan = computed(() => resolveStrike(doc.value));
const attackerBands = computed(() => bands(plan.value).attacker);
const defenderBands = computed(() => bands(plan.value).defender);
const markerEvents = computed(() => plan.value.events.filter((event) => event.id !== "enterIdle" && event.id !== "returnIdle"));
const headLeft = computed(() => `${(playhead.value / Math.max(plan.value.durationMs, 1)) * 100}%`);
const missingActions = computed(() => {
  const names: string[] = [];
  const attacker = clipById(doc.value, plan.value.attackerClipId);
  const defender = clipById(doc.value, plan.value.defenderClipId);
  if (visibleActionFrames(attacker, "attack").length === 0) names.push("出招");
  if (visibleActionFrames(defender, "hit").length === 0) names.push("受击");
  return names;
});
const characterPlace = computed(() => (doc.value.characterSide === "left" ? "当前角色站左，对手站右。" : "当前角色站右，对手站左。"));
const opponentPlace = computed(() => {
  if (!doc.value.opponentClipId) return "还没有演示对手。";
  if (doc.value.opponentClipId === doc.value.characterClipId) return "演示对手沿用当前角色的待机和受击。";
  return `演示对手：${clipById(doc.value, doc.value.opponentClipId)?.name ?? "未找到"}。`;
});
const readiness = computed(() => {
  const attacker = clipById(doc.value, plan.value.attackerClipId);
  const defender = clipById(doc.value, plan.value.defenderClipId);
  const rows = [
    row("攻击方 · 待机", visibleActionFrames(attacker, "idle").length, false),
    row("攻击方 · 出招", visibleActionFrames(attacker, "attack").length, false),
    row("受击方 · 待机", visibleActionFrames(defender, "idle").length, false),
    row("受击方 · 受击", visibleActionFrames(defender, "hit").length, false),
    row("飞出物", effectCount("projectile"), true),
    row("打中爆开", effectCount("impact"), true),
  ];
  return rows;
});
const alignText = computed(() => alignLabel(doc.value, selectedEvent.value));
const alignFrame = computed(() => (selectedEvent.value === "projectile" ? doc.value.projectileFrame : doc.value.hitFrame));
const offsetEvent = computed(() => selectedEvent.value === "impact" || selectedEvent.value === "number" || selectedEvent.value === "defenderHit");
const offsetValue = computed(() => {
  if (selectedEvent.value === "impact") return doc.value.impactOffsetMs;
  if (selectedEvent.value === "number") return doc.value.numberOffsetMs;
  return doc.value.defenderHitOffsetMs;
});
const currentEventLabel = computed(() => plan.value.events.find((event) => event.id === selectedEvent.value)?.label ?? "命中");
const uploadNames = computed(() => uploadFiles.value.map((file) => file.name).join("、"));
const beatAtStart = computed(() => beatIndex() <= 0);
const beatAtEnd = computed(() => beatIndex() >= plan.value.events.length - 1);

useDirtyGuard(dirty, saveDraft, confirmLeave);

function row(label: string, count: number, optional: boolean): { label: string; text: string; lack: boolean } {
  if (count > 0) return { label, text: optional ? "可选 · 已备" : "已备", lack: false };
  return { label, text: optional ? "无素材，将跳过" : "缺", lack: !optional };
}

function effectCount(action: "projectile" | "impact"): number {
  return doc.value.clips.reduce((total, clip) => total + visibleActionFrames(clip, action).length, 0);
}

function actionCount(action: ActionId): string {
  const count = visibleActionFrames(selectedClip.value, action).length;
  if (action === "projectile" || action === "impact") return count > 0 ? `可选 · ${count} 帧` : "可选 · 未指定";
  return count > 0 ? `已指定 · ${count} 帧` : "未指定";
}

function selectClip(id: string): void {
  selectedClipId.value = id;
  selectedFrameIds.value = [];
  pinnedHiddenId.value = null;
  loopAction.value = null;
  loop.value = false;
  selectionPlayback.value = false;
  selectionCursor.value = 0;
  selectionPlaylist.value = [];
  slider.value = 0;
  playing.value = false;
}

function pickCharacter(id: string): void {
  doc.value.characterClipId = id;
  syncActiveActorToProfiles(doc.value, "character");
  restartStrike();
}

function pickSkill(id: string): void {
  doc.value.skillClipId = id;
  syncActiveSkillToProfiles(doc.value);
  restartStrike();
}

function pickBoss(id: string): void {
  doc.value.opponentClipId = id;
  syncActiveActorToProfiles(doc.value, "opponent");
  restartStrike();
}

function setCharacter(id: string): void {
  doc.value.characterClipId = id;
  ElMessage.success(id === doc.value.opponentClipId ? "这套素材同时是当前角色和演示对手" : "已标为当前角色");
}

function setOpponent(id: string): void {
  doc.value.opponentClipId = id;
  ElMessage.success(id === doc.value.characterClipId ? "这套素材同时是当前角色和演示对手" : "已标为演示对手");
}

function previewAction(action: ActionId): void {
  if (visibleActionFrames(selectedClip.value, action).length === 0) {
    ElMessage.info("请先在胶片上把可见帧指定成这个动作");
    return;
  }
  loopAction.value = action;
  loop.value = true;
  slider.value = 0;
  pinnedHiddenId.value = null;
  playing.value = true;
}

const selectionCount = computed(() => selectedFrameIds.value.length);
const selectedFrames = computed(() => selectedClip.value?.frames.filter((frame) => selectedFrameIds.value.includes(frame.id)) ?? []);
const selectionText = computed(() => {
  if (!selectedClip.value) return "先上传一套素材";
  if (selectionCount.value === 0) return "还没有选中帧。单击一帧，或按住 Shift 选中一整段。";
  return `已选 ${selectionCount.value} 帧，下面的动作、时长和隐藏都会作用到这些帧。`;
});
const selectionAction = computed(() => {
  const frames = selectedFrames.value;
  if (frames.length === 0) return "";
  const first = frames[0]?.action ?? "";
  return frames.every((frame) => (frame.action ?? "") === first) ? first : "";
});
const selectionDuration = computed(() => {
  const frames = selectedFrames.value;
  if (frames.length === 0) return 83;
  const first = frames[0]?.durationMs ?? 83;
  return frames.every((frame) => frame.durationMs === first) ? first : first;
});
const selectionHidden = computed(() => selectedFrames.value.length > 0 && selectedFrames.value.every((frame) => frame.hidden));
const selectionPlayMs = computed(() => selectedFrames.value.reduce((sum, frame) => sum + frame.durationMs, 0));
const clipPlayMs = computed(() => selectedClip.value?.frames.reduce((sum, frame) => sum + frame.durationMs, 0) ?? 0);
const selectionSpanText = computed(() => {
  const clip = selectedClip.value;
  if (!clip || selectedFrameIds.value.length === 0) return "";
  const picked = new Set(selectedFrameIds.value);
  const indexes = clip.frames.flatMap((frame, index) => (picked.has(frame.id) ? [index + 1] : []));
  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  if (first == null || last == null) return "";
  if (last - first + 1 === indexes.length) {
    const where = first === last ? `第 ${first} 帧` : `第 ${first} 到 ${last} 帧`;
    return `${where}，共 ${indexes.length} 帧，`;
  }
  return `选中的 ${indexes.length} 帧，`;
});

function formatPlayTime(ms: number): string {
  return `${(ms / 1000).toFixed(2)} 秒（${ms} 毫秒）`;
}

function selectAll(): void {
  selectedFrameIds.value = selectedClip.value?.frames.map((frame) => frame.id) ?? [];
}

function selectUnassigned(): void {
  selectedFrameIds.value = selectedClip.value?.frames.filter((frame) => !frame.action).map((frame) => frame.id) ?? [];
}

function clearSelection(): void {
  selectedFrameIds.value = [];
}

function pushUndo(): void {
  undoStack.value.push(JSON.stringify(doc.value));
  if (undoStack.value.length > 30) undoStack.value.shift();
}

function undoLast(): void {
  const prev = undoStack.value.pop();
  if (!prev) return;
  doc.value = JSON.parse(prev) as BattlePreviewDocument;
  ElMessage.info("已撤销上一步操作");
}

function startRename(clip: PreviewClip): void {
  renamingClipId.value = clip.id;
  renameDraft.value = clip.name;
}

function commitRename(clip: PreviewClip): void {
  if (renamingClipId.value !== clip.id) return;
  const trimmed = renameDraft.value.trim().slice(0, 40);
  renamingClipId.value = null;
  if (!trimmed || trimmed === clip.name) return;
  pushUndo();
  clip.name = trimmed;
}

function setClipCategory(clip: PreviewClip, category: ClipCategory): void {
  pushUndo();
  clip.category = category;
  if (clip.id === selectedClipId.value && category !== libraryTab.value) keepTabSelection();
}

function keepTabSelection(): void {
  if (visibleClips.value.some((clip) => clip.id === selectedClipId.value)) return;
  const next = visibleClips.value[0];
  if (next) selectClip(next.id);
  else {
    selectedClipId.value = "";
    selectedFrameIds.value = [];
    playing.value = false;
    selectionPlayback.value = false;
  }
}

function setClipFacing(clip: PreviewClip, facing: Side): void {
  pushUndo();
  clip.facing = facing;
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
}

function toggleClipFacing(clip: PreviewClip): void {
  pushUndo();
  clip.facing = (clip.facing ?? "right") === "right" ? "left" : "right";
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
}

function setClipScale(clip: PreviewClip, value: number | undefined): void {
  if (value == null) return;
  clip.scale = Math.min(3, Math.max(0.3, Math.round(value * 100) / 100));
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
}

function setClipOffset(clip: PreviewClip, axis: "x" | "y", value: number | undefined): void {
  if (value == null) return;
  const clamped = Math.min(400, Math.max(-400, Math.round(value)));
  if (axis === "x") clip.offsetX = clamped;
  else clip.offsetY = clamped;
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
}

function setSkillDelivery(clip: PreviewClip, delivery: DeliveryType): void {
  pushUndo();
  clip.deliveryType = delivery;
  syncActiveSkillToProfiles(doc.value);
}

function setSkillArc(clip: PreviewClip, value: number | undefined): void {
  if (value == null) return;
  clip.arcHeight = Math.min(400, Math.max(0, Math.round(value)));
  syncActiveSkillToProfiles(doc.value);
}

function setSkillFlightMs(clip: PreviewClip, value: number | undefined): void {
  if (value == null) return;
  clip.flightMs = Math.min(3000, Math.max(80, Math.round(value)));
  syncActiveSkillToProfiles(doc.value);
}

function setSkillSize(clip: PreviewClip, field: "projectileSize" | "impactSize", value: number | undefined): void {
  if (value == null) return;
  clip[field] = Math.min(600, Math.max(20, Math.round(value)));
  syncActiveSkillToProfiles(doc.value);
}

function setSkillBlend(clip: PreviewClip, on: boolean): void {
  clip.blendMode = on ? "add" : "normal";
  syncActiveSkillToProfiles(doc.value);
}

function setSkillRotate(clip: PreviewClip, on: boolean): void {
  clip.rotateToDirection = on;
  syncActiveSkillToProfiles(doc.value);
}

type ActorRole = "character" | "opponent";
type AnchorKind = "muzzle" | "hitPoint";

const HIT_PRESETS: Record<string, AnchorPoint> = {
  chest: { forward: -0.15, up: 0.5 },
  head: { forward: 0, up: 1 },
  feet: { forward: 0, up: 0 },
};

function actorKey(role: ActorRole): string | null {
  if (role === "character") return doc.value.activeCharacterKey ?? null;
  return doc.value.activeOpponentKey ?? null;
}

function storedActorProfile(role: ActorRole): ActorProfile | undefined {
  const key = actorKey(role);
  if (!key) return undefined;
  return doc.value.actorProfiles?.[key];
}

function anchorPercent(role: ActorRole, kind: AnchorKind, axis: "forward" | "up"): number {
  const profile = storedActorProfile(role);
  const point = kind === "muzzle" ? resolveMuzzle(profile) : resolveHitPoint(profile);
  return Math.round(point[axis] * 100);
}

function ensureActorProfile(role: ActorRole): ActorProfile {
  const key = role === "character" ? (doc.value.activeCharacterKey ?? "player:default") : (doc.value.activeOpponentKey ?? "custom_boss:preview");
  if (role === "character") doc.value.activeCharacterKey = key;
  else doc.value.activeOpponentKey = key;
  if (!doc.value.actorProfiles) doc.value.actorProfiles = {};
  const existing = doc.value.actorProfiles[key];
  if (existing) return existing;
  const clip = role === "character" ? selectedCharacterClip.value : selectedOpponentClip.value;
  const created: ActorProfile = {
    entityKey: key,
    ...(role === "opponent" && key === "custom_boss:preview" ? { label: "当前对手" } : {}),
    clipId: clip?.id ?? null,
    facing: clip?.facing ?? "right",
    scale: clip?.scale ?? 1,
    offsetX: clip?.offsetX ?? 0,
    offsetY: clip?.offsetY ?? 0,
  };
  doc.value.actorProfiles[key] = created;
  return created;
}

function clampAnchor(axis: "forward" | "up", value: number): number {
  const min = axis === "forward" ? -1.5 : -0.5;
  const max = axis === "forward" ? 1.5 : 2;
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100));
}

function setAnchorPercent(role: ActorRole, kind: AnchorKind, axis: "forward" | "up", percent: number | undefined): void {
  if (percent == null) return;
  const profile = ensureActorProfile(role);
  const current = kind === "muzzle" ? resolveMuzzle(profile) : resolveHitPoint(profile);
  profile[kind] = { ...current, [axis]: clampAnchor(axis, percent / 100) };
}

function applyHitPreset(role: ActorRole, preset: string): void {
  const point = HIT_PRESETS[preset];
  if (!point) return;
  ensureActorProfile(role).hitPoint = { ...point };
}

function hitPreset(role: ActorRole): string {
  const point = storedActorProfile(role)?.hitPoint;
  if (!point) return "chest";
  for (const [name, preset] of Object.entries(HIT_PRESETS)) {
    if (Math.abs(point.forward - preset.forward) < 0.001 && Math.abs(point.up - preset.up) < 0.001) return name;
  }
  return "";
}

function resetAnchors(): void {
  for (const role of ["character", "opponent"] as const) {
    const profile = storedActorProfile(role);
    if (!profile) continue;
    delete profile.muzzle;
    delete profile.hitPoint;
  }
}

function sideOfRole(role: ActorRole): Side {
  if (role === "character") return doc.value.characterSide;
  return doc.value.characterSide === "left" ? "right" : "left";
}

function startDuel(): void {
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
  syncActiveSkillToProfiles(doc.value);
  if (!duelLeft.clipId) duelLeft.clipId = doc.value.characterClipId ?? characterChoices.value[0]?.id ?? null;
  if (!duelRight.clipId) duelRight.clipId = doc.value.opponentClipId ?? bossChoices.value[0]?.id ?? duelLeft.clipId;
  duelPlayhead.value = 0;
  duelPlaying.value = true;
}

function onSelectCharacterProfile(key: string): void {
  if (!key) return;
  const meta = allCharacterOptions.value.find((item) => item.key === key);
  switchActorProfile(doc.value, "character", key, meta?.name);
  restartStrike();
}

function onSelectOpponentProfile(key: string): void {
  if (!key) return;
  const meta = allOpponentOptions.value.find((item) => item.key === key);
  switchActorProfile(doc.value, "opponent", key, meta?.name);
  restartStrike();
}

function onSelectSkillProfile(key: string): void {
  if (!key) return;
  const meta = allSkillOptions.value.find((item) => item.key === key);
  switchSkillProfile(doc.value, key, { label: meta?.name, fxType: meta?.fxType });
  restartStrike();
}

async function createCustomProfile(kind: "character" | "opponent" | "skill"): Promise<void> {
  const titleMap = { character: "新建人物档案", opponent: "新建 Boss 档案", skill: "新建技能档案" };
  try {
    const res = await ElMessageBox.prompt("请输入档案名称：", titleMap[kind], {
      confirmButtonText: "创建",
      cancelButtonText: "取消",
      inputPattern: /\S+/,
      inputErrorMessage: "名称不能为空",
    });
    const label = res.value.trim().slice(0, 40);
    const id = `${Date.now().toString(36)}`;
    if (kind === "character") {
      switchActorProfile(doc.value, "character", `custom_char:${id}`, label);
    } else if (kind === "opponent") {
      switchActorProfile(doc.value, "opponent", `custom_boss:${id}`, label);
    } else {
      switchSkillProfile(doc.value, `custom_skill:${id}`, { label });
    }
    ElMessage.success(`已创建并切换到「${label}」`);
  } catch {
    // 取消创建
  }
}

function updateHitFeel<K extends keyof HitFeelConfig>(field: K, value: HitFeelConfig[K]): void {
  const next: HitFeelConfig = { ...currentHitFeel.value, [field]: value };
  doc.value.hitFeel = next;
  syncActiveSkillToProfiles(doc.value);
}

function testSfx(preset: SfxPreset): void {
  playSfx(preset);
}

function pickDuelActor(side: "left" | "right", key: string): void {
  if (!key) return;
  const target = side === "left" ? duelLeft : duelRight;
  const list = side === "left" ? allCharacterOptions.value : allOpponentOptions.value;
  const meta = list.find((item) => item.key === key);
  const prof = doc.value.actorProfiles?.[key];
  target.actorKey = key;
  if (meta) {
    target.name = meta.name.split("（")[0] || meta.name;
    target.maxHp = meta.hp;
    target.attackPower = meta.attack;
    target.intervalMs = meta.intervalMs;
  }
  if (prof?.clipId) target.clipId = prof.clipId;
  syncDuelPresetToDoc();
}

function pickDuelSkill(side: "left" | "right", slotIndex: 0 | 1, key: string): void {
  const target = side === "left" ? duelLeft : duelRight;
  const slot = target.skills[slotIndex];
  if (!slot) return;
  if (!key) {
    slot.skillKey = null;
    slot.skillClipId = null;
    slot.name = slotIndex === 0 ? "普攻" : "绝技";
    syncDuelPresetToDoc();
    return;
  }
  const meta = allSkillOptions.value.find((item) => item.key === key);
  const prof = doc.value.skillProfiles?.[key];
  slot.skillKey = key;
  slot.name = meta?.name.split("（")[0] || key;
  slot.multiplier = meta?.multiplier ?? (slotIndex === 0 ? 1 : 2);
  slot.skillClipId = prof?.skillClipId ?? null;
  syncDuelPresetToDoc();
}

function syncDuelPresetToDoc(): void {
  doc.value.duelPreset = {
    left: {
      actorKey: duelLeft.actorKey ?? null,
      name: duelLeft.name,
      maxHp: duelLeft.maxHp,
      attackPower: duelLeft.attackPower,
      intervalMs: duelLeft.intervalMs,
      basicSkillKey: duelLeft.skills[0]?.skillKey ?? null,
      ultSkillKey: duelLeft.skills[1]?.skillKey ?? null,
    },
    right: {
      actorKey: duelRight.actorKey ?? null,
      name: duelRight.name,
      maxHp: duelRight.maxHp,
      attackPower: duelRight.attackPower,
      intervalMs: duelRight.intervalMs,
      basicSkillKey: duelRight.skills[0]?.skillKey ?? null,
      ultSkillKey: duelRight.skills[1]?.skillKey ?? null,
    },
  };
}

function assign(action: ActionId | null): void {
  const clip = selectedClip.value;
  if (!clip || selectedFrameIds.value.length === 0) return;
  pushUndo();
  const ids = new Set(selectedFrameIds.value);
  let replaced = 0;
  let count = 0;
  for (const frame of clip.frames) {
    if (!ids.has(frame.id)) continue;
    count += 1;
    if (frame.action && action && frame.action !== action) replaced += 1;
    frame.action = action;
  }
  const label = action ? actionLabel[action] : "未分配";
  ElMessage.success(replaced > 0 ? `已把 ${count} 帧改成${label}，其中 ${replaced} 帧原来是别的动作` : `已把 ${count} 帧设为${label}`);
}

function assignChoice(value: string): void {
  assign(value === "" ? null : (value as ActionId));
}

function setDuration(value: number | undefined): void {
  const clip = selectedClip.value;
  if (!clip || value == null) return;
  const ms = Math.round(value);
  if (ms < 30 || ms > 400) return;
  const ids = new Set(selectedFrameIds.value);
  if (ids.size === 0) return;
  pushUndo();
  for (const frame of clip.frames) {
    if (ids.has(frame.id)) frame.durationMs = ms;
  }
}

async function deleteSelectedFrames(): Promise<void> {
  const clip = selectedClip.value;
  if (!clip || selectedFrameIds.value.length === 0) return;
  const count = selectedFrameIds.value.length;
  try {
    await ElMessageBox.confirm(`从「${clip.name}」拿掉选中的 ${count} 帧？保存草稿前可以撤销。`, "删除帧", {
      confirmButtonText: "删除",
      cancelButtonText: "取消",
      type: "warning",
    });
  } catch {
    return;
  }
  pushUndo();
  const ids = new Set(selectedFrameIds.value);
  clip.frames = clip.frames.filter((frame) => !ids.has(frame.id));
  selectedFrameIds.value = [];
  if (pinnedHiddenId.value && ids.has(pinnedHiddenId.value)) pinnedHiddenId.value = null;
  selectionPlayback.value = false;
  playing.value = false;
  if (slider.value > sliderMax.value) slider.value = sliderMax.value;
  ElMessage.success(`已拿掉 ${count} 帧。保存草稿前可以撤销。`);
}

function setHidden(value: string | number | boolean): void {
  const hidden = value === true;
  const clip = selectedClip.value;
  if (!clip) return;
  const ids = new Set(selectedFrameIds.value);
  if (ids.size === 0) return;
  pushUndo();
  for (const frame of clip.frames) {
    if (ids.has(frame.id)) frame.hidden = hidden;
  }
  if (hidden && shownFrame.value) pinnedHiddenId.value = shownFrame.value.id;
  if (!hidden) pinnedHiddenId.value = null;
  if (slider.value > sliderMax.value) slider.value = sliderMax.value;
}

function focusFrame(index: number, extend: boolean): void {
  const clip = selectedClip.value;
  if (!clip) return;
  const frame = clip.frames[index];
  if (!frame) return;
  selectionPlayback.value = false;
  playing.value = false;
  if (loopAction.value && frame.action !== loopAction.value) {
    loopAction.value = null;
    loop.value = false;
  }
  if (extend && anchorIndex.value != null) {
    const start = Math.min(anchorIndex.value, index);
    const end = Math.max(anchorIndex.value, index);
    selectedFrameIds.value = clip.frames.slice(start, end + 1).map((item) => item.id);
  } else {
    anchorIndex.value = index;
    selectedFrameIds.value = [frame.id];
  }
  if (frame.hidden) pinnedHiddenId.value = frame.id;
  else {
    pinnedHiddenId.value = null;
    const playIndex = playable.value.findIndex((item) => item.frame.id === frame.id);
    if (playIndex >= 0) slider.value = playIndex;
  }
}

function onFramePointerDown(index: number, event: PointerEvent): void {
  ranging = !event.shiftKey;
  focusFrame(index, event.shiftKey);
}

function onFramePointerEnter(index: number): void {
  if (!ranging || anchorIndex.value == null || !selectedClip.value) return;
  const start = Math.min(anchorIndex.value, index);
  const end = Math.max(anchorIndex.value, index);
  selectedFrameIds.value = selectedClip.value.frames.slice(start, end + 1).map((frame) => frame.id);
}

function onSlide(): void {
  selectionPlayback.value = false;
  playing.value = false;
  pinnedHiddenId.value = null;
  highlightFrame(playable.value[Math.min(slider.value, sliderMax.value)]?.frame);
}

function highlightFrame(frame: PreviewFrame | undefined): void {
  const clip = selectedClip.value;
  if (!clip || !frame) return;
  const index = clip.frames.findIndex((item) => item.id === frame.id);
  if (index < 0) return;
  anchorIndex.value = index;
  if (!(selectedFrameIds.value.length === 1 && selectedFrameIds.value[0] === frame.id)) {
    selectedFrameIds.value = [frame.id];
  }
  const strip = filmStrip.value;
  const cell = strip?.children.item(index) as HTMLElement | null;
  if (!strip || !cell) return;
  const left = cell.offsetLeft;
  const right = left + cell.offsetWidth;
  if (left < strip.scrollLeft) strip.scrollLeft = left;
  else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
}

function step(delta: number): void {
  const clip = selectedClip.value;
  if (!clip || clip.frames.length === 0) return;
  const currentIndex = shownClipIndex.value;
  const nextIndex = currentIndex < 0 ? (delta > 0 ? 0 : -1) : currentIndex + delta;
  if (nextIndex < 0 || nextIndex >= clip.frames.length) return;
  focusFrame(nextIndex, false);
}

function togglePlay(): void {
  if (playing.value) {
    playing.value = false;
    return;
  }
  selectionPlayback.value = false;
  playing.value = true;
}

function playSelection(): void {
  const frames = selectionSequence.value.slice();
  if (frames.length === 0) return;
  selectionPlaylist.value = frames;
  loopAction.value = null;
  selectionCursor.value = 0;
  organizeElapsed = 0;
  selectionPlayback.value = true;
  revealFrame(frames[0]);
  playing.value = true;
}

function revealFrame(frame: PreviewFrame | undefined): void {
  if (!frame) return;
  if (frame.hidden) {
    pinnedHiddenId.value = frame.id;
    return;
  }
  pinnedHiddenId.value = null;
  const playIndex = playable.value.findIndex((item) => item.frame.id === frame.id);
  if (playIndex >= 0) slider.value = playIndex;
}

function bandStyle(block: BandBlock): Record<string, string> {
  const duration = Math.max(plan.value.durationMs, 1);
  return { left: `${(block.startMs / duration) * 100}%`, width: `${((block.endMs - block.startMs) / duration) * 100}%` };
}

function markerLeft(timeMs: number): string {
  return `${(timeMs / Math.max(plan.value.durationMs, 1)) * 100}%`;
}

function markerWord(id: StrikeEventId): string {
  if (id === "attackStart") return "出手";
  if (id === "projectile") return "飞出";
  if (id === "hit") return "命中";
  if (id === "impact") return "爆开";
  if (id === "number") return "数字";
  return "受击";
}

function beatIndex(): number {
  let index = 0;
  plan.value.events.forEach((event, eventIndex) => {
    if (event.timeMs <= playhead.value + 1) index = eventIndex;
  });
  return index;
}

function stepBeat(delta: number): void {
  strikePlaying.value = false;
  const next = beatIndex() + delta;
  const event = plan.value.events[next];
  if (!event) return;
  playhead.value = event.timeMs;
  selectedEvent.value = event.id;
}

function jumpTo(id: StrikeEventId): void {
  const event = plan.value.events.find((item) => item.id === id);
  if (!event) return;
  strikePlaying.value = false;
  playhead.value = event.timeMs;
  selectedEvent.value = id;
}

function restartStrike(): void {
  playhead.value = 0;
  selectedEvent.value = "enterIdle";
}

function scrub(event: PointerEvent): void {
  const track = event.currentTarget as HTMLElement;
  const duration = Math.max(plan.value.durationMs, 1);
  const apply = (ev: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / Math.max(rect.width, 1)));
    playhead.value = ratio * duration;
    strikePlaying.value = false;
  };
  apply(event);
  const move = (ev: PointerEvent) => apply(ev);
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function beginDrag(eventId: StrikeEventId, _event: PointerEvent): void {
  if (eventId === "enterIdle" || eventId === "returnIdle") return;
  const track = timeTrack.value;
  if (!track) return;
  strikePlaying.value = false;
  const duration = Math.max(resolveStrike(doc.value).durationMs, 1);
  const move = (ev: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / Math.max(rect.width, 1)));
    doc.value = moveEvent(doc.value, eventId, ratio * duration);
    selectedEvent.value = eventId;
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function setAlignFrame(value: number | undefined): void {
  if (value == null) return;
  const frame = Math.max(1, Math.round(value));
  if (selectedEvent.value === "projectile") doc.value.projectileFrame = frame;
  else {
    doc.value.hitMode = "attackFrame";
    doc.value.hitFrame = frame;
  }
}

function toggleHitMode(): void {
  doc.value.hitMode = doc.value.hitMode === "projectileArrive" ? "attackFrame" : "projectileArrive";
}

function setOffset(value: number | undefined): void {
  if (value == null) return;
  const ms = Math.round(value);
  if (selectedEvent.value === "impact") doc.value.impactOffsetMs = ms;
  else if (selectedEvent.value === "number") doc.value.numberOffsetMs = ms;
  else doc.value.defenderHitOffsetMs = ms;
}

function applyDuelPresetFromDoc(d: BattlePreviewDocument): void {
  const preset = d.duelPreset;
  if (!preset) {
    duelLeft.clipId = d.characterClipId ?? null;
    duelRight.clipId = d.opponentClipId ?? null;
    return;
  }
  const applyFighter = (target: DuelFighterConfig, src: NonNullable<BattlePreviewDocument["duelPreset"]>["left"], fallbackClipId: string | null) => {
    target.actorKey = src.actorKey;
    target.name = src.name;
    target.maxHp = src.maxHp;
    target.attackPower = src.attackPower;
    target.intervalMs = src.intervalMs;
    const profClip = src.actorKey ? d.actorProfiles?.[src.actorKey]?.clipId : null;
    target.clipId = profClip ?? fallbackClipId;

    const applySkillSlot = (slotIdx: 0 | 1, skKey: string | null) => {
      const slot = target.skills[slotIdx];
      if (!slot) return;
      slot.skillKey = skKey;
      const skMeta = skKey ? allSkillOptions.value.find((s) => s.key === skKey) : undefined;
      const skProf = skKey ? d.skillProfiles?.[skKey] : undefined;
      slot.name = skMeta?.name.split("（")[0] || skProf?.label || (slotIdx === 0 ? "普攻" : "绝技");
      slot.multiplier = skMeta?.multiplier ?? (slotIdx === 0 ? 1 : 2);
      slot.skillClipId = skProf?.skillClipId ?? null;
    };
    applySkillSlot(0, src.basicSkillKey);
    applySkillSlot(1, src.ultSkillKey);
  };
  applyFighter(duelLeft, preset.left, d.characterClipId);
  applyFighter(duelRight, preset.right, d.opponentClipId);
}

async function loadDraft(): Promise<void> {
  loadError.value = "";
  try {
    const [body, cat] = await Promise.all([
      api<{ draft: BattlePreviewDocument | null }>("/admin/battle-preview/draft"),
      api<PreviewCatalog>("/admin/battle-preview/catalog").catch(() => emptyCatalog()),
    ]);
    catalog.value = cat;
    const loadedDoc = body.draft ?? emptyDocument();
    if (!loadedDoc.activeCharacterKey) loadedDoc.activeCharacterKey = "player:default";
    if (!loadedDoc.activeSkillKey) loadedDoc.activeSkillKey = "skill:basic";
    if (!loadedDoc.activeOpponentKey && cat.opponents[0]) loadedDoc.activeOpponentKey = cat.opponents[0].key;
    applyDuelPresetFromDoc(loadedDoc);
    doc.value = loadedDoc;
    savedRaw.value = JSON.stringify(doc.value);
    everSaved.value = body.draft != null;
    loaded.value = true;
    selectedClipId.value = doc.value.characterClipId ?? doc.value.clips[0]?.id ?? "";
    const opened = doc.value.clips.find((clip) => clip.id === selectedClipId.value);
    if (opened) libraryTab.value = clipCategoryOf(opened);
    await preload();
    try {
      await api("/admin/battle-preview/prune", { method: "POST", body: JSON.stringify({ keep: [] }) });
    } catch {
      ElMessage.warning("没能清掉上次没保存的临时帧，下次保存时还会再清");
    }
  } catch (error) {
    loaded.value = false;
    loadError.value = error instanceof Error ? error.message : "草稿没有读出来";
  }
}

async function saveDraft(): Promise<boolean> {
  if (saving.value) return false;
  syncActiveActorToProfiles(doc.value, "character");
  syncActiveActorToProfiles(doc.value, "opponent");
  syncActiveSkillToProfiles(doc.value);
  if (!dirty.value) return true;
  saving.value = true;
  saveError.value = "";
  try {
    const saved = await api<{ draft: BattlePreviewDocument }>("/admin/battle-preview/draft", {
      method: "PUT",
      body: JSON.stringify(doc.value),
    });
    doc.value = saved.draft;
    savedRaw.value = JSON.stringify(saved.draft);
    everSaved.value = true;
    undoStack.value = [];
    ElMessage.success("草稿已保存，不会改到线上。");
    return true;
  } catch (error) {
    saveError.value = error instanceof ApiError || error instanceof Error ? error.message : "保存失败";
    return false;
  } finally {
    saving.value = false;
  }
}

async function publishActors(): Promise<void> {
  if (dirty.value) {
    const ok = await saveDraft();
    if (!ok) return;
  }
  publishing.value = true;
  try {
    const saved = await api<{ version: number }>("/admin/battle-preview/publish", { method: "POST" });
    ElMessage.success(`已写入内容版本 ${saved.version}。游戏按演员 id 播放，不再读草稿。`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发布失败");
  } finally {
    publishing.value = false;
  }
}

async function preload(): Promise<void> {
  clearImages();
  const failed: string[] = [];
  for (const clip of doc.value.clips) {
    for (const frame of clip.frames) {
      try {
        await loadFrame(clip.id, frame);
      } catch {
        failed.push(frame.name);
      }
    }
  }
  if (failed.length > 0) ElMessage.error(`有 ${failed.length} 帧没有载入`);
}

async function loadFrame(clipId: string, frame: PreviewFrame): Promise<void> {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`/admin/battle-preview/clips/${clipId}/frames/${frame.name}`, { headers });
  if (!response.ok) throw new Error("有一帧加载失败");
  const objectUrl = URL.createObjectURL(await response.blob());
  const image = new Image();
  image.src = objectUrl;
  await image.decode();
  images.set(frame.id, image);
  thumbs[frame.id] = objectUrl;
}

function clearImages(): void {
  for (const url of Object.values(thumbs)) URL.revokeObjectURL(url);
  for (const key of Object.keys(thumbs)) delete thumbs[key];
  images.clear();
}

function adoptClip(clip: PreviewClip): void {
  clip.category = libraryTab.value;
  doc.value.clips.push(clip);
  if (libraryTab.value === "character" && !doc.value.characterClipId) {
    doc.value.characterClipId = clip.id;
    if (!doc.value.opponentClipId) doc.value.opponentClipId = clip.id;
  }
  if (libraryTab.value === "boss" && !doc.value.opponentClipId) doc.value.opponentClipId = clip.id;
  selectedClipId.value = clip.id;
  selectedFrameIds.value = [];
  void preload();
}

function openUpload(): void {
  uploadPhase.value = "pick";
  uploadMode.value = "append";
  uploadFiles.value = [];
  uploadError.value = "";
  uploadPercent.value = 0;
  uploadStep.value = "上传";
  uploadOpen.value = true;
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  uploadFiles.value = Array.from(input.files ?? []);
  input.value = "";
  uploadPhase.value = "pick";
  uploadError.value = "";
}

function startUpload(): void {
  if (uploadFiles.value.length === 0 || uploadPhase.value === "running") return;
  uploadPhase.value = "running";
  uploadStep.value = "上传";
  uploadPercent.value = 5;
  uploadError.value = "";
  const form = new FormData();
  const targetClip = selectedClip.value;
  const replacing = uploadMode.value === "replace" && targetClip != null;
  if (targetClip) {
    form.append("clipId", targetClip.id);
    form.append("mode", replacing ? "replace" : "append");
  }
  for (const file of uploadFiles.value) form.append("files", file);
  const xhr = new XMLHttpRequest();
  uploadXhr = xhr;
  xhr.open("POST", "/admin/battle-preview/clips");
  const token = getToken();
  if (token) xhr.setRequestHeader("authorization", `Bearer ${token}`);
  xhr.upload.onprogress = (progress) => {
    if (!progress.lengthComputable) return;
    uploadPercent.value = Math.max(5, Math.round((progress.loaded / progress.total) * 70));
  };
  xhr.upload.onload = () => {
    uploadStep.value = "抽帧";
    uploadPercent.value = Math.max(uploadPercent.value, 85);
  };
  xhr.onerror = () => finishUploadError("网络中断，没有传到服务器");
  xhr.onabort = () => {
    uploadPhase.value = "pick";
    uploadXhr = null;
  };
  xhr.onload = () => {
    uploadXhr = null;
    if (xhr.status < 200 || xhr.status >= 300) {
      let message = "上传失败";
      try {
        message = (JSON.parse(xhr.responseText) as { error?: { message?: string } }).error?.message ?? message;
      } catch {
        message = "上传失败";
      }
      finishUploadError(message);
      return;
    }
    const body = JSON.parse(xhr.responseText) as { clip?: PreviewClip; frames?: PreviewFrame[] };
    uploadStep.value = "完成";
    uploadPercent.value = 100;
    const target = targetClip ? doc.value.clips.find((clip) => clip.id === targetClip.id) ?? null : null;
    if (body.frames && target) {
      pushUndo();
      if (replacing) target.frames = body.frames;
      else target.frames.push(...body.frames);
      selectedClipId.value = target.id;
      selectedFrameIds.value = [];
      uploadPhase.value = "pick";
      uploadOpen.value = false;
      void preload();
      ElMessage.success(
        replacing
          ? `已覆盖，现在是 ${body.frames.length} 帧。还没保存，刷新会丢掉这次上传。`
          : `又接上 ${body.frames.length} 帧。原来的帧和动作标注留着。还没保存，刷新会丢掉这次上传。`,
      );
      return;
    }
    if (body.frames && !target) {
      finishUploadError("当前人物不在了，帧没有接上");
      return;
    }
    if (!body.clip) {
      finishUploadError("上传结果不完整");
      return;
    }
    uploadPhase.value = "pick";
    adoptClip(body.clip);
    uploadOpen.value = false;
    ElMessage.success(`抽出 ${body.clip.frames.length} 帧。还没保存，刷新会丢掉这次上传。`);
  };
  xhr.send(form);
}

function finishUploadError(message: string): void {
  uploadPhase.value = "failed";
  uploadError.value = message;
}

function repick(): void {
  uploadPhase.value = "pick";
  uploadFiles.value = [];
  uploadError.value = "";
}

async function confirmCancelUpload(): Promise<boolean> {
  if (uploadPhase.value !== "running") return true;
  try {
    await ElMessageBox.confirm("取消后，这次已经抽出但还没写进草稿的帧会丢掉。", "取消处理", {
      confirmButtonText: "确定取消",
      cancelButtonText: "继续处理",
      type: "warning",
    });
  } catch {
    return false;
  }
  uploadXhr?.abort();
  uploadPhase.value = "pick";
  return true;
}

async function cancelUpload(): Promise<void> {
  if (await confirmCancelUpload()) uploadOpen.value = false;
}

function onUploadBeforeClose(done: () => void): void {
  void confirmCancelUpload().then((ok) => {
    if (ok) done();
  });
}

async function deleteClip(clip: PreviewClip): Promise<void> {
  try {
    await ElMessageBox.confirm(`确定删掉「${clip.name}」这一套画面，以及它上面的动作分配？`, "删除素材", {
      confirmButtonText: "确定删除",
      cancelButtonText: "取消删除",
      type: "warning",
    });
  } catch {
    return;
  }
  const saved = JSON.parse(savedRaw.value) as BattlePreviewDocument;
  const stored = saved.clips.some((item) => item.id === clip.id);
  if (!stored) {
    try {
      await api(`/admin/battle-preview/clips/${clip.id}`, { method: "DELETE" });
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : "没有删掉");
      return;
    }
  }
  doc.value.clips = doc.value.clips.filter((item) => item.id !== clip.id);
  if (doc.value.characterClipId === clip.id) doc.value.characterClipId = doc.value.clips[0]?.id ?? null;
  if (doc.value.opponentClipId === clip.id) doc.value.opponentClipId = doc.value.characterClipId;
  if (selectedClipId.value === clip.id) selectedClipId.value = doc.value.characterClipId ?? "";
  ElMessage.success(stored ? "已从列表去掉。保存草稿后才会从草稿里删掉。" : "已删掉这套还没保存的素材。");
}

function confirmLeave(): Promise<LeaveChoice> {
  leaveOpen.value = true;
  return new Promise((resolve) => {
    leaveResolver = resolve;
  });
}

function chooseLeave(choice: LeaveChoice): void {
  const resolve = leaveResolver;
  leaveResolver = null;
  leaveOpen.value = false;
  if (choice === "discard") {
    void api("/admin/battle-preview/prune", { method: "POST", body: JSON.stringify({ keep: [] }) }).catch(() => undefined);
  }
  resolve?.(choice);
}

function onLeaveDialogClose(): void {
  if (leaveResolver) chooseLeave("stay");
}

function drawCheck(): void {
  const canvas = checkCanvas.value;
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;
  const cw = canvas?.width ?? 840;
  const ch = canvas?.height ?? 480;
  if (checkBgTheme.value === "checker") {
    for (let y = 0; y < ch; y += 16) {
      for (let x = 0; x < cw; x += 16) {
        ctx.fillStyle = (x / 16 + y / 16) % 2 === 0 ? "#d7d7d7" : "#f3f3f3";
        ctx.fillRect(x, y, 16, 16);
      }
    }
  } else if (checkBgTheme.value === "grass") {
    ctx.fillStyle = "#24523a";
    ctx.fillRect(0, 0, cw, ch);
    if (bgReady) ctx.drawImage(battleBg, 0, 0, cw, ch);
  } else {
    ctx.fillStyle = "#191c22";
    ctx.fillRect(0, 0, cw, ch);
  }
  const clip = selectedClip.value;
  const current = shownFrame.value;
  if (!clip || !current) {
    ctx.fillStyle = checkBgTheme.value === "checker" ? "#666" : "#ddd";
    ctx.font = "16px sans-serif";
    ctx.fillText(clip ? "这一帧还没有画面" : "还没有画面", 24, 40);
    return;
  }
  const index = clip.frames.findIndex((frame) => frame.id === current.id);
  const blend: BlendMode = addPreview.value && clipCategoryOf(clip) === "skill" ? "add" : "normal";
  if (onion.value) {
    drawFit(ctx, imageOf(clip.frames[index - 1]), 0.28, cw, ch, blend);
    drawFit(ctx, imageOf(clip.frames[index + 1]), 0.22, cw, ch, blend);
  }
  drawFit(ctx, imageOf(current), 1, cw, ch, blend);
}

function drawFit(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  alpha: number,
  cw = 840,
  ch = 480,
  blend: BlendMode = "normal",
): void {
  if (!image) return;
  const scale = Math.min(cw / image.width, ch / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (blend === "add") ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(image, (cw - width) / 2, (ch - height) / 2, width, height);
  ctx.restore();
}

function drawStageBg(ctx: CanvasRenderingContext2D): void {
  ctx.clearRect(0, 0, STAGE_W, STAGE_H);
  if (bgTheme.value === "grass") {
    ctx.fillStyle = "#1a3328";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    if (bgReady) ctx.drawImage(battleBg, 0, 350, STAGE_W, 1640);
    else {
      ctx.fillStyle = "#24523a";
      ctx.fillRect(0, 350, STAGE_W, 1640);
    }
  } else if (bgTheme.value === "cave") {
    const grad = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    grad.addColorStop(0, "#12131c");
    grad.addColorStop(0.55, "#232538");
    grad.addColorStop(1, "#14141d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.fillStyle = "rgba(120, 140, 210, 0.08)";
    ctx.fillRect(0, FEET_Y - 10, STAGE_W, 12);
  } else {
    ctx.fillStyle = "#23262b";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.fillStyle = "#343942";
    ctx.fillRect(0, FEET_Y - 6, STAGE_W, 6);
  }
}

function actorAnchors(
  side: Side,
  clip: PreviewClip | null,
  profileKey?: string | null,
): { x: number; y: number; scale: number; mirror: boolean } {
  const profile = profileKey ? doc.value.actorProfiles?.[profileKey] : undefined;
  const scale = profile?.scale ?? clip?.scale ?? 1;
  const x = FEET_X[side] + (profile?.offsetX ?? clip?.offsetX ?? 0);
  const y = FEET_Y + (profile?.offsetY ?? clip?.offsetY ?? 0);
  const facing: Side = profile?.facing ?? clip?.facing ?? "right";
  const mirror = shouldMirrorClip({ id: clip?.id ?? "", name: clip?.name ?? "", frames: clip?.frames ?? [], facing }, side);
  return { x, y, scale, mirror };
}

function profileKeyForSide(side: Side): string | null {
  if (side === doc.value.characterSide) return doc.value.activeCharacterKey ?? null;
  return doc.value.activeOpponentKey ?? null;
}

function muzzlePoint(side: Side, clip: PreviewClip | null, profileKey?: string | null): { x: number; y: number } {
  const anchor = actorAnchors(side, clip, profileKey);
  const dir: 1 | -1 = side === "left" ? 1 : -1;
  const h = DISPLAY_H * anchor.scale;
  const profile = profileKey ? doc.value.actorProfiles?.[profileKey] : undefined;
  return anchorStagePoint(anchor.x, anchor.y, h, dir, resolveMuzzle(profile));
}

function targetChestPoint(side: Side, clip: PreviewClip | null, profileKey?: string | null): { x: number; y: number } {
  const anchor = actorAnchors(side, clip, profileKey);
  const dir: 1 | -1 = side === "left" ? 1 : -1;
  const h = DISPLAY_H * anchor.scale;
  const profile = profileKey ? doc.value.actorProfiles?.[profileKey] : undefined;
  return anchorStagePoint(anchor.x, anchor.y, h, dir, resolveHitPoint(profile));
}

function drawStage(): void {
  const canvas = stageCanvas.value;
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;

  if (previewTab.value === "duel") {
    const tl = duelTimeline.value;
    const pose: DuelPose = duelPoseAt(doc.value, tl, duelPlayhead.value);
    const shakePx = pose.shakeIntensity * pose.shakeRatio;
    ctx.save();
    if (shakePx > 0.5) {
      const dx = (Math.random() * 2 - 1) * shakePx;
      const dy = (Math.random() * 2 - 1) * shakePx;
      ctx.translate(dx, dy);
    }
    drawStageBg(ctx);
    drawDuelStage(ctx, tl, pose);
    ctx.restore();
    return;
  }

  const pose = poseAt(doc.value, plan.value, playhead.value);
  const shakePx = editAnchors.value ? 0 : plan.value.hitFeel.shakeIntensity * pose.shakeRatio;
  ctx.save();
  if (shakePx > 0.5) {
    const dx = (Math.random() * 2 - 1) * shakePx;
    const dy = (Math.random() * 2 - 1) * shakePx;
    ctx.translate(dx, dy);
  }
  drawStageBg(ctx);

  const attackerSide = doc.value.attackerSide;
  const defenderSide: Side = attackerSide === "left" ? "right" : "left";
  const attackerClip = clipById(doc.value, plan.value.attackerClipId);
  const defenderClip = clipById(doc.value, plan.value.defenderClipId);
  const skillClip = clipById(doc.value, doc.value.skillClipId);
  const deliveryType = skillClip?.deliveryType ?? "straight";
  const arcHeight = skillClip?.arcHeight ?? 120;

  const attackerKey = profileKeyForSide(attackerSide);
  const defenderKey = profileKeyForSide(defenderSide);
  drawActor(ctx, attackerSide, pose.attackerFrameId, attackerClip, 0, attackerKey);
  drawActor(ctx, defenderSide, pose.defenderFrameId, defenderClip, deliveryType === "self" ? 0 : pose.flashAlpha, defenderKey);

  const skillProfile = doc.value.activeSkillKey ? doc.value.skillProfiles?.[doc.value.activeSkillKey] : undefined;
  const visual = resolveSkillVisual(skillClip, skillProfile);
  const startPt = muzzlePoint(attackerSide, attackerClip, attackerKey);
  const endPt = targetChestPoint(defenderSide, defenderClip, defenderKey);
  const progress = projectileProgress(plan.value, playhead.value);
  if (progress != null && pose.projectileFrameId) {
    drawFlying(ctx, pose.projectileFrameId, startPt, endPt, progress, deliveryType, arcHeight, attackerSide, visual);
  }
  if (pose.impactFrameId) {
    const impactSide = deliveryType === "self" ? attackerSide : defenderSide;
    const impactClip = deliveryType === "self" ? attackerClip : defenderClip;
    const impactKey = deliveryType === "self" ? attackerKey : defenderKey;
    const impactPt = targetChestPoint(impactSide, impactClip, impactKey);
    drawBurst(ctx, pose.impactFrameId, impactPt, visual);
  }
  if (pose.showNumber) {
    const numAnchor = actorAnchors(defenderSide, defenderClip, defenderKey);
    drawDamageText(ctx, plan.value.numberText, numAnchor.x, numAnchor.y - DISPLAY_H * numAnchor.scale - 70, false, 0, "演示");
  }
  if (showMockUi.value) {
    drawMockHud(ctx, attackerClip?.name ?? "我方主角", defenderClip?.name ?? "演示对手", 1000, 1000, 1000, 1000);
  }
  if (showMarks.value) {
    mark(ctx, startPt.x, startPt.y, "出手");
    if (plan.value.projectileStartMs != null) mark(ctx, (startPt.x + endPt.x) / 2, Math.min(startPt.y, endPt.y) - 60, "飞出");
    mark(ctx, endPt.x, endPt.y, "命中");
    const defAnchor = actorAnchors(defenderSide, defenderClip, defenderKey);
    mark(ctx, defAnchor.x, defAnchor.y - DISPLAY_H * defAnchor.scale - 130, "数字");
  }
  if (editAnchors.value) drawAnchorHandles(ctx);
  ctx.restore();
}

function drawDuelStage(ctx: CanvasRenderingContext2D, tl: DuelTimeline, pose: DuelPose): void {
  const leftClip = clipById(doc.value, tl.leftClipId);
  const rightClip = clipById(doc.value, tl.rightClipId);
  const leftKey = duelLeft.actorKey;
  const rightKey = duelRight.actorKey;

  drawActor(ctx, "left", pose.leftFrameId, leftClip, pose.leftFlashAlpha, leftKey);
  drawActor(ctx, "right", pose.rightFrameId, rightClip, pose.rightFlashAlpha, rightKey);

  for (const proj of pose.projectiles) {
    const atkClip = proj.attackerSide === "left" ? leftClip : rightClip;
    const defClip = proj.defenderSide === "left" ? leftClip : rightClip;
    const atkKey = proj.attackerSide === "left" ? leftKey : rightKey;
    const defKey = proj.defenderSide === "left" ? leftKey : rightKey;
    const startPt = muzzlePoint(proj.attackerSide, atkClip, atkKey);
    const endPt = targetChestPoint(proj.defenderSide, defClip, defKey);
    drawFlying(ctx, proj.frameId, startPt, endPt, proj.progress, proj.deliveryType, proj.arcHeight, proj.attackerSide, {
      projectileSize: proj.projectileSize,
      blendMode: proj.blendMode,
      rotateToDirection: proj.rotateToDirection,
    });
  }

  for (const imp of pose.impacts) {
    const targetClip = imp.side === "left" ? leftClip : rightClip;
    const targetKey = imp.side === "left" ? leftKey : rightKey;
    const pt = targetChestPoint(imp.side, targetClip, targetKey);
    drawBurst(ctx, imp.frameId, pt, { impactSize: imp.impactSize, blendMode: imp.blendMode });
  }

  for (const num of pose.numbers) {
    const targetClip = num.side === "left" ? leftClip : rightClip;
    const targetKey = num.side === "left" ? leftKey : rightKey;
    const anchor = actorAnchors(num.side, targetClip, targetKey);
    drawDamageText(ctx, num.text, anchor.x, anchor.y - DISPLAY_H * anchor.scale - 60, num.isHeal, num.progress);
  }

  drawMockHud(ctx, tl.leftName, tl.rightName, pose.leftHp, tl.leftMaxHp, pose.rightHp, tl.rightMaxHp);

  if (pose.winner) {
    ctx.save();
    ctx.fillStyle = "rgba(10, 14, 18, 0.72)";
    ctx.fillRect(140, 740, STAGE_W - 280, 220);
    ctx.strokeStyle = pose.winner === "left" ? "#f4c95d" : "#e36d6d";
    ctx.lineWidth = 4;
    ctx.strokeRect(140, 740, STAGE_W - 280, 220);
    ctx.textAlign = "center";
    ctx.fillStyle = pose.winner === "left" ? "#ffe382" : "#ff9b9b";
    ctx.font = "bold 64px sans-serif";
    ctx.fillText(pose.winner === "left" ? "战斗胜利" : "战斗失败", STAGE_W / 2, 845);
    ctx.fillStyle = "#e8e8e8";
    ctx.font = "30px sans-serif";
    ctx.fillText(`${pose.winner === "left" ? tl.leftName : tl.rightName} 胜出`, STAGE_W / 2, 910);
    ctx.restore();
  }
}

function drawDamageText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseY: number,
  isHeal: boolean,
  floatProgress: number,
  subText?: string,
): void {
  const y = baseY - floatProgress * 60;
  ctx.save();
  ctx.globalAlpha = floatProgress > 0.75 ? Math.max(0, 1 - (floatProgress - 0.75) * 4) : 1;
  ctx.textAlign = "center";
  ctx.lineWidth = 8;
  ctx.strokeStyle = isHeal ? "#164e2a" : "#8a3b12";
  ctx.fillStyle = isHeal ? "#9effb8" : "#fff4c2";
  ctx.font = "bold 72px sans-serif";
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  if (subText) {
    ctx.font = "28px sans-serif";
    ctx.fillStyle = "#ffe27a";
    ctx.fillText(subText, x, y + 36);
  }
  ctx.restore();
}

function drawMockHud(
  ctx: CanvasRenderingContext2D,
  leftName: string,
  rightName: string,
  leftHp: number,
  leftMaxHp: number,
  rightHp: number,
  rightMaxHp: number,
): void {
  ctx.save();
  // 顶部血条区
  ctx.fillStyle = "rgba(12, 18, 22, 0.72)";
  ctx.fillRect(0, 350, STAGE_W, 130);
  drawHpBar(ctx, 48, 390, 420, leftName, leftHp, leftMaxHp, "#4cc97a");
  drawHpBar(ctx, STAGE_W - 468, 390, 420, rightName, rightHp, rightMaxHp, "#e25b5b");

  // 底部菜单占位区
  if (showMockUi.value) {
    ctx.fillStyle = "rgba(12, 18, 22, 0.78)";
    ctx.fillRect(0, 1790, STAGE_W, 200);
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.font = "28px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("模拟底部功能栏 / 技能栏占位区", STAGE_W / 2, 1898);
  }
  ctx.restore();
}

function drawHpBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  name: string,
  hp: number,
  maxHp: number,
  color: string,
): void {
  ctx.fillStyle = "#f2efe4";
  ctx.font = "bold 26px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(name, x, y);
  ctx.textAlign = "right";
  ctx.font = "24px sans-serif";
  ctx.fillText(`${hp} / ${maxHp}`, x + width, y);
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fillRect(x, y + 14, width, 24);
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  ctx.fillStyle = color;
  ctx.fillRect(x, y + 14, width * ratio, 24);
}

let flashCanvas: HTMLCanvasElement | null = null;

function drawActor(
  ctx: CanvasRenderingContext2D,
  side: Side,
  frameId: string | null,
  clip: PreviewClip | null = null,
  flashAlpha = 0,
  profileKey?: string | null,
): void {
  const image = frameId ? images.get(frameId) : undefined;
  const anchor = actorAnchors(side, clip, profileKey);
  const displayH = DISPLAY_H * anchor.scale;
  if (!image) {
    ctx.fillStyle = "rgba(20, 16, 12, 0.45)";
    ctx.fillRect(anchor.x - 70, anchor.y - displayH, 140, displayH);
    ctx.fillStyle = "#fff";
    ctx.font = "24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("缺画面", anchor.x, anchor.y - displayH / 2);
    return;
  }
  const scale = displayH / image.height;
  const width = image.width * scale;
  ctx.save();
  ctx.translate(anchor.x, anchor.y);
  if (anchor.mirror) ctx.scale(-1, 1);
  ctx.drawImage(image, -width / 2, -displayH, width, displayH);
  if (flashAlpha > 0.02) {
    if (!flashCanvas) flashCanvas = document.createElement("canvas");
    if (flashCanvas.width !== image.width || flashCanvas.height !== image.height) {
      flashCanvas.width = image.width;
      flashCanvas.height = image.height;
    }
    const fCtx = flashCanvas.getContext("2d");
    if (fCtx) {
      fCtx.clearRect(0, 0, flashCanvas.width, flashCanvas.height);
      fCtx.globalCompositeOperation = "source-over";
      fCtx.drawImage(image, 0, 0);
      fCtx.globalCompositeOperation = "source-in";
      fCtx.fillStyle = "#ffffff";
      fCtx.fillRect(0, 0, flashCanvas.width, flashCanvas.height);
      ctx.globalAlpha = flashAlpha;
      ctx.drawImage(flashCanvas, -width / 2, -displayH, width, displayH);
    }
  }
  ctx.restore();
}

type FxDrawOptions = {
  mirror?: boolean;
  angle?: number | null;
  blend?: BlendMode;
};

function drawFlying(
  ctx: CanvasRenderingContext2D,
  frameId: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  progress: number,
  deliveryType: DeliveryType,
  arcHeight: number,
  attackerSide: Side,
  visual: { projectileSize: number; blendMode: BlendMode; rotateToDirection: boolean },
): void {
  const pt = projectilePoint(start.x, start.y, end.x, end.y, progress, deliveryType, arcHeight);
  const angle = visual.rotateToDirection
    ? projectileAngle(start.x, start.y, end.x, end.y, progress, deliveryType, arcHeight)
    : null;
  drawCentered(ctx, images.get(frameId), pt.x, pt.y, visual.projectileSize, {
    mirror: angle == null && attackerSide === "right",
    angle,
    blend: visual.blendMode,
  });
}

function drawBurst(
  ctx: CanvasRenderingContext2D,
  frameId: string,
  pt: { x: number; y: number },
  visual: { impactSize: number; blendMode: BlendMode },
): void {
  drawCentered(ctx, images.get(frameId), pt.x, pt.y, visual.impactSize, { blend: visual.blendMode });
}

function drawCentered(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  x: number,
  y: number,
  height: number,
  options: FxDrawOptions | boolean = false,
): void {
  if (!image) return;
  const fx: FxDrawOptions = typeof options === "boolean" ? { mirror: options } : options;
  const scale = height / image.height;
  const width = image.width * scale;
  ctx.save();
  if (fx.blend === "add") ctx.globalCompositeOperation = "lighter";
  ctx.translate(x, y);
  if (fx.angle != null && Number.isFinite(fx.angle)) {
    if (Math.cos(fx.angle) >= 0) ctx.rotate(fx.angle);
    else {
      ctx.rotate(fx.angle - Math.PI);
      ctx.scale(-1, 1);
    }
  } else if (fx.mirror) {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
  ctx.restore();
}

function drawAnchorHandles(ctx: CanvasRenderingContext2D): void {
  const roles: ActorRole[] = [];
  if (selectedCharacterClip.value) roles.push("character");
  if (selectedOpponentClip.value) roles.push("opponent");
  for (const role of roles) {
    const side = sideOfRole(role);
    const clip = role === "character" ? selectedCharacterClip.value : selectedOpponentClip.value;
    const key = profileKeyForSide(side);
    const muzzle = muzzlePoint(side, clip, key);
    const hit = targetChestPoint(side, clip, key);
    drawHandle(ctx, muzzle.x, muzzle.y, "#3b82f6", anchorHandleText(role, "muzzle"));
    drawHandle(ctx, hit.x, hit.y, "#e36d6d", anchorHandleText(role, "hitPoint"));
  }
}

function anchorHandleText(role: ActorRole, kind: AnchorKind): string {
  const who = role === "character" ? "人物" : "对手";
  const what = kind === "muzzle" ? "出手" : "命中";
  return `${who}${what} 前${anchorPercent(role, kind, "forward")} 上${anchorPercent(role, kind, "up")}`;
}

function drawHandle(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, text: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(x, y, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.font = "28px sans-serif";
  ctx.textBaseline = "middle";
  const width = ctx.measureText(text).width;
  const placeLeft = x > STAGE_W * 0.62;
  const boxX = placeLeft ? x - width - 64 : x + 48;
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(boxX, y - 20, width + 16, 40);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, boxX + 8, y);
  ctx.restore();
}

const dragAnchor = ref<{ role: ActorRole; kind: AnchorKind } | null>(null);

function canvasPoint(event: PointerEvent): { x: number; y: number } | null {
  const canvas = stageCanvas.value;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height,
  };
}

function onStagePointerDown(event: PointerEvent): void {
  if (!editAnchors.value || previewTab.value !== "strike") return;
  const pt = canvasPoint(event);
  if (!pt) return;
  let best: { role: ActorRole; kind: AnchorKind } | null = null;
  let bestDistance = 90;
  for (const role of ["character", "opponent"] as const) {
    const clip = role === "character" ? selectedCharacterClip.value : selectedOpponentClip.value;
    if (!clip) continue;
    const side = sideOfRole(role);
    const key = profileKeyForSide(side);
    const points: { kind: AnchorKind; x: number; y: number }[] = [
      { kind: "muzzle", ...muzzlePoint(side, clip, key) },
      { kind: "hitPoint", ...targetChestPoint(side, clip, key) },
    ];
    for (const point of points) {
      const distance = Math.hypot(point.x - pt.x, point.y - pt.y);
      if (distance < bestDistance) {
        best = { role, kind: point.kind };
        bestDistance = distance;
      }
    }
  }
  if (!best) return;
  dragAnchor.value = best;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onStagePointerMove(event: PointerEvent): void {
  const drag = dragAnchor.value;
  if (!drag) return;
  const pt = canvasPoint(event);
  if (!pt) return;
  writeAnchorFromCanvas(drag.role, drag.kind, pt);
}

function onStagePointerUp(): void {
  dragAnchor.value = null;
}

function writeAnchorFromCanvas(role: ActorRole, kind: AnchorKind, point: { x: number; y: number }): void {
  const side = sideOfRole(role);
  const clip = role === "character" ? selectedCharacterClip.value : selectedOpponentClip.value;
  const key = profileKeyForSide(side);
  const anchor = actorAnchors(side, clip, key);
  const dir: 1 | -1 = side === "left" ? 1 : -1;
  const height = DISPLAY_H * anchor.scale;
  if (height <= 0) return;
  const profile = ensureActorProfile(role);
  profile[kind] = {
    forward: clampAnchor("forward", (dir * (point.x - anchor.x)) / height),
    up: clampAnchor("up", (anchor.y - point.y) / height),
  };
}

function mark(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(x - 36, y - 18, 72, 28);
  ctx.fillStyle = "#fff";
  ctx.font = "20px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(text, x, y + 2);
}

function imageOf(frame: PreviewFrame | undefined): HTMLImageElement | undefined {
  return frame ? images.get(frame.id) : undefined;
}

function advanceStrip(dt: number): void {
  const frames = playable.value;
  if (frames.length === 0) {
    playing.value = false;
    return;
  }
  organizeElapsed += dt;
  let guard = 0;
  while (guard < 8 && frames[slider.value] && organizeElapsed >= frames[slider.value].frame.durationMs) {
    organizeElapsed -= frames[slider.value].frame.durationMs;
    if (slider.value >= frames.length - 1) {
      if (loop.value) slider.value = 0;
      else {
        playing.value = false;
        organizeElapsed = 0;
        break;
      }
    } else slider.value += 1;
    guard += 1;
  }
  highlightFrame(frames[Math.min(slider.value, frames.length - 1)]?.frame);
}

function advanceSelection(dt: number): void {
  const frames = selectionPlaylist.value;
  if (frames.length === 0) {
    playing.value = false;
    selectionPlayback.value = false;
    return;
  }
  if (selectionCursor.value >= frames.length) selectionCursor.value = 0;
  organizeElapsed += dt;
  let guard = 0;
  while (guard < 8 && frames[selectionCursor.value] && organizeElapsed >= frames[selectionCursor.value].durationMs) {
    organizeElapsed -= frames[selectionCursor.value].durationMs;
    if (selectionCursor.value >= frames.length - 1) {
      if (loop.value) selectionCursor.value = 0;
      else {
        playing.value = false;
        organizeElapsed = 0;
        break;
      }
    } else selectionCursor.value += 1;
    guard += 1;
  }
  revealFrame(frames[selectionCursor.value]);
}

function tick(now: number): void {
  const dt = Math.max(0, now - lastTick);
  if (mode.value === "organize" && playing.value) {
    if (selectionPlayback.value) advanceSelection(dt);
    else advanceStrip(dt);
  }
  if (mode.value === "preview" && previewTab.value === "strike" && strikePlaying.value) {
    const duration = Math.max(plan.value.durationMs, 1);
    const prevHead = playhead.value;
    const rawNext = prevHead + dt * playbackSpeed.value;
    if (!soundMuted.value && rawNext > prevHead) {
      const atkMs = plan.value.attackStartMs;
      const hitMs = plan.value.hitMs;
      if (prevHead <= atkMs && rawNext >= atkMs) playSfx(plan.value.hitFeel.castSfx);
      if (prevHead <= hitMs && rawNext >= hitMs) playSfx(plan.value.hitFeel.hitSfx);
    }
    if (strikeLoop.value) playhead.value = rawNext % duration;
    else {
      playhead.value = Math.min(rawNext, duration);
      if (rawNext >= duration) strikePlaying.value = false;
    }
  }
  if (mode.value === "preview" && previewTab.value === "duel" && duelPlaying.value) {
    const duration = Math.max(duelTimeline.value.durationMs, 1);
    const prevHead = duelPlayhead.value;
    const rawNext = prevHead + dt * playbackSpeed.value;
    if (!soundMuted.value && rawNext > prevHead) {
      for (const ev of duelTimeline.value.events) {
        if (prevHead <= ev.attackStartMs && rawNext >= ev.attackStartMs) playSfx(ev.hitFeel.castSfx);
        if (prevHead <= ev.hitMs && rawNext >= ev.hitMs) playSfx(ev.hitFeel.hitSfx);
      }
    }
    if (duelLoop.value) duelPlayhead.value = rawNext % duration;
    else {
      duelPlayhead.value = Math.min(rawNext, duration);
      if (rawNext >= duration) duelPlaying.value = false;
    }
  }
  lastTick = now;
  if (mode.value === "organize") drawCheck();
  else drawStage();
  raf = requestAnimationFrame(tick);
}

watch([duelLeft, duelRight], () => {
  if (loaded.value) syncDuelPresetToDoc();
}, { deep: true });

watch(playing, (value) => {
  if (!value || selectionPlayback.value) return;
  organizeElapsed = 0;
  if (playable.value.length > 0 && slider.value >= playable.value.length - 1) slider.value = 0;
  highlightFrame(playable.value[Math.min(slider.value, Math.max(playable.value.length - 1, 0))]?.frame);
});

watch(previewTab, (tab) => {
  if (tab === "duel") {
    syncActiveActorToProfiles(doc.value, "character");
    syncActiveActorToProfiles(doc.value, "opponent");
    syncActiveSkillToProfiles(doc.value);
    if (!duelLeft.clipId) duelLeft.clipId = doc.value.characterClipId ?? characterChoices.value[0]?.id ?? null;
    if (!duelRight.clipId) duelRight.clipId = doc.value.opponentClipId ?? bossChoices.value[0]?.id ?? duelLeft.clipId;
  }
});

watch(playable, (frames) => {
  if (slider.value > frames.length - 1) slider.value = Math.max(0, frames.length - 1);
});

watch(libraryTab, () => {
  keepTabSelection();
});

function stopRange(): void {
  ranging = false;
}

function onKeyDown(ev: KeyboardEvent): void {
  const target = ev.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "z") {
    if (mode.value === "organize") {
      ev.preventDefault();
      undoLast();
    }
    return;
  }

  if (ev.code === "Space") {
    ev.preventDefault();
    if (mode.value === "organize") playing.value = !playing.value;
    else if (previewTab.value === "strike") strikePlaying.value = !strikePlaying.value;
    else duelPlaying.value = !duelPlaying.value;
    return;
  }

  if (mode.value === "organize") {
    if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      step(-1);
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      step(1);
    } else if (ev.key >= "1" && ev.key <= "5") {
      const action = actionIds[Number(ev.key) - 1];
      if (action && selectionCount.value > 0) assign(action);
    } else if (ev.key.toLowerCase() === "h" && selectionCount.value > 0) {
      setHidden(!selectionHidden.value);
    }
  } else if (previewTab.value === "strike") {
    if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      stepBeat(-1);
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      stepBeat(1);
    }
  }
}

onMounted(() => {
  void loadDraft();
  lastTick = performance.now();
  raf = requestAnimationFrame(tick);
  window.addEventListener("pointerup", stopRange);
  window.addEventListener("keydown", onKeyDown);
});

onUnmounted(() => {
  cancelAnimationFrame(raf);
  window.removeEventListener("pointerup", stopRange);
  window.removeEventListener("keydown", onKeyDown);
  uploadXhr?.abort();
  clearImages();
});
</script>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 132px);
  min-height: 680px;
  min-width: 960px;
}
.page.is-preview {
  height: calc(100vh - 132px);
  overflow: hidden;
}
.toolbar,
.transport,
.panel-title,
.duration,
.quick,
.ready,
.action-row,
.clip-row,
.event-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar h1 {
  margin: 0;
  font-size: 18px;
}
.spacer {
  flex: 1;
}
.who,
.hint,
.clip-row span,
.action-row em,
.ready em,
.event-row em {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.banner {
  margin-top: 8px;
}
.workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  margin-top: 8px;
}
.col {
  width: 280px;
  flex: none;
  overflow: auto;
  padding: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}
.library {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.library-tabs {
  display: flex;
  width: 100%;
  margin-bottom: 8px;
}
.library-tabs :deep(.el-radio-button) {
  flex: 1;
}
.library-tabs :deep(.el-radio-button__inner) {
  width: 100%;
  padding-left: 0;
  padding-right: 0;
}
.library-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.upload-anchor {
  align-self: flex-start;
}
.col-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}
.col h2,
.field {
  margin: 12px 0 6px;
  font-size: 13px;
}
.frame-inspector {
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 14px 12px;
}
.frame-inspector h2,
.frame-inspector .field,
.frame-inspector .hint,
.frame-inspector p {
  margin: 0;
}
.inspector-block {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}
.inspector-block .el-select {
  width: 100%;
}
.frame-inspector .quick {
  flex-wrap: wrap;
  gap: 8px;
}
.frame-inspector .quick .el-button + .el-button {
  margin-left: 0;
}
.timing {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  line-height: 1.5;
  font-size: 13px;
}
.wide {
  width: 100%;
}
.stack,
.upload-mode {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
.upload-mode {
  gap: 6px;
  margin: 12px 0;
}
.clip-row,
.action-row,
.event-row,
.textish {
  width: 100%;
  margin-top: 6px;
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.clip-row {
  flex-direction: column;
  align-items: flex-start;
}
.clip-head {
  display: flex;
  width: 100%;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.role-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.role {
  border: 1px solid var(--el-border-color);
  background: transparent;
  border-radius: 999px;
  padding: 2px 8px;
  cursor: pointer;
}
.role.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 600;
}
.danger-text {
  border: 0;
  background: transparent;
  color: var(--el-color-danger);
  cursor: pointer;
}
.clip-row.on,
.event-row.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.row-actions button,
.textish {
  border: 0;
  background: transparent;
  color: var(--el-color-primary);
  cursor: pointer;
  padding: 0;
}
.ready,
.action-row,
.event-row {
  justify-content: space-between;
}
.ready em.lack {
  color: var(--el-color-warning);
}
.check {
  width: min(100%, 960px);
  height: auto;
  aspect-ratio: 2 / 1;
  align-self: center;
}
.preview-layout {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 640px minmax(0, 1fr);
  gap: 12px;
  margin-top: 8px;
}
.preview-side .el-select {
  width: 100%;
}
.preview-side {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}
.preview-bar,
.preview-events,
.batch {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: flex-end;
}
.ready-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
}
.stage-center {
  flex: 1;
  min-height: 0;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  background: #efe8dc;
  border-radius: 8px;
  padding: 12px 0;
}
.preview-layout .stage-center {
  width: auto;
  min-width: 0;
  height: 100%;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 8px 0;
}
.phone {
  height: 96%;
  aspect-ratio: 1080 / 2340;
  box-sizing: border-box;
  border: 12px solid #1b1b1b;
  border-radius: 28px;
  overflow: hidden;
  background: #163024;
}
.preview-layout .phone {
  width: auto;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  aspect-ratio: 1080 / 2340;
}
.phone.bare {
  border-color: transparent;
  border-radius: 0;
}
.phone canvas {
  width: 100%;
  height: 100%;
  display: block;
}
.empty {
  margin: auto;
  max-width: 420px;
  text-align: center;
}
.dock {
  flex: none;
  margin-top: 8px;
  padding: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}
.slider {
  flex: 1;
  min-width: 120px;
}
.film {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-top: 8px;
}
.cell {
  flex: 0 0 auto;
  width: 84px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.cell.on {
  border-color: var(--el-color-primary);
}
.cell.picked {
  outline: 3px solid var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.cell.hidden {
  opacity: 0.4;
}
.cell img {
  width: 76px;
  height: 42px;
  object-fit: contain;
  background: repeating-conic-gradient(#d7d7d7 0% 25%, #f3f3f3 0% 50%) 50% / 12px 12px;
}
.cell em {
  font-style: normal;
  font-size: 11px;
  color: #fff;
  border-radius: 4px;
  padding: 0 4px;
}
.tone-idle {
  background: #2f7d4a;
}
.tone-attack {
  background: #c47b2b;
}
.tone-hit {
  background: #b42318;
}
.tone-projectile {
  background: #1d6fbf;
}
.tone-impact {
  background: #7a4db3;
}
.timeline {
  margin-top: 8px;
}
.band {
  display: grid;
  grid-template-columns: 52px 1fr;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.track {
  position: relative;
  height: 28px;
  background: var(--el-fill-color);
  border-radius: 6px;
}
.block {
  position: absolute;
  top: 2px;
  height: 24px;
  border: 0;
  border-radius: 4px;
  color: #fff;
  font-size: 12px;
  overflow: hidden;
}
.block.idle {
  background: #2f7d4a;
}
.block.attack {
  background: #c47b2b;
  cursor: ew-resize;
}
.block.hit {
  background: #b42318;
}
.head {
  position: absolute;
  top: -4px;
  width: 2px;
  height: 36px;
  background: #111;
  pointer-events: none;
}
.markers {
  position: relative;
  height: 28px;
  margin-left: 60px;
}
.marker {
  position: absolute;
  top: 4px;
  transform: translateX(-50%);
  border: 0;
  background: transparent;
  color: var(--el-text-color-primary);
  font-size: 12px;
  cursor: ew-resize;
}
.marker.skip {
  opacity: 0.45;
  text-decoration: line-through;
}
.file {
  display: none;
}
.align {
  margin-top: 8px;
}
.clip-ops {
  display: flex;
  gap: 8px;
}
.link-text {
  border: 0;
  background: transparent;
  color: var(--el-color-primary);
  cursor: pointer;
  padding: 0;
  font-size: 12px;
}
.clip-meta-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 4px 0;
}
.panel-tools {
  display: flex;
  align-items: center;
  gap: 12px;
}
.preview-subtabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.stage-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.actor-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.transform-box {
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.transform-row,
.tune-grid {
  align-items: center;
  font-size: 12px;
}
.tune-grid {
  display: grid;
  gap: 8px 10px;
  justify-content: start;
  width: max-content;
  max-width: 100%;
}
.body-tune {
  grid-template-columns: 48px 128px 128px 128px 72px;
}
.anchor-tune {
  grid-template-columns: 72px 96px 128px 128px;
}
.tune-h {
  color: var(--el-text-color-secondary);
}
.tune-grid :deep(.el-input-number) {
  width: 128px;
}
.preview-side .anchor-tune :deep(.el-select) {
  width: 96px;
}
.tune-grid .el-button {
  width: 72px;
  margin: 0;
}
.tune-reset {
  align-self: flex-start;
}
.skill-delivery {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.duel-card {
  padding: 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.duel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
}
.profile-box,
.hitfeel-box,
.duel-log {
  padding: 8px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.profile-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}
.profile-row,
.sfx-row {
  display: grid;
  grid-template-columns: 56px 1fr auto;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.hitfeel-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.hitfeel-grid label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.duel-log-list {
  max-height: 150px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.duel-log-list p {
  margin: 0;
  opacity: 0.45;
  line-height: 1.4;
}
.duel-log-list p.past {
  opacity: 0.9;
}
.duel-log-list p.active {
  opacity: 1;
  color: var(--el-color-primary);
  font-weight: 600;
}
.duel-log-list span {
  margin-right: 4px;
  color: var(--el-text-color-secondary);
}
.duel-log-list em {
  font-style: normal;
  font-weight: 600;
  margin-right: 4px;
}
</style>
