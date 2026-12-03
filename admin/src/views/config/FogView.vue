<template>
  <div class="page">
    <header class="toolbar">
      <h1>迷雾地图</h1>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      <el-button @click="addMap">新增一张图</el-button>
    </header>
    <p v-if="error" class="error">{{ error }}</p>
    <el-select v-model="mapId" placeholder="选择地图" style="width: 240px">
      <el-option v-for="map in config.maps" :key="map.id" :label="map.displayName" :value="map.id" />
    </el-select>
    <div v-if="current" class="grid" :style="{ gridTemplateColumns: `repeat(${current.cols}, 36px)` }">
      <button
        v-for="cell in cells"
        :key="cell.key"
        type="button"
        class="cell"
        :class="{ block: cell.block, monster: cell.monster, selected: cell.key === selected }"
        @click="selected = cell.key"
      >
        {{ cell.label }}
      </button>
    </div>
    <label v-if="monster" class="actor">
      怪物 {{ monster.name }} 的演员
      <input v-model="monster.actorId" placeholder="actor id，例如 boss_wolf" />
    </label>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, ref } from "vue";
import { api } from "../../api";

type FogObject = { id: string; kind: string; x: number; y: number; name?: string; actorId?: string };
type FogMap = {
  id: string;
  displayName: string;
  rows: number;
  cols: number;
  spawn: { x: number; y: number };
  blocks: { x: number; y: number }[];
  objects: FogObject[];
};
type FogConfig = { maps: FogMap[]; defaultMapId: string; travelPointsMax: number; travelCostPerStep: number; revealRadius: number; initialReveal: number };

const config = ref<FogConfig>({ maps: [], defaultMapId: "", travelPointsMax: 0, travelCostPerStep: 0, revealRadius: 0, initialReveal: 0 });
const mapId = ref("");
const selected = ref("");
const saving = ref(false);
const error = ref("");

const current = computed(() => config.value.maps.find((map) => map.id === mapId.value) ?? null);
const cells = computed(() => {
  const map = current.value;
  if (!map) return [];
  const out: { key: string; label: string; block: boolean; monster: boolean }[] = [];
  for (let y = 0; y < map.rows; y += 1) {
    for (let x = 0; x < map.cols; x += 1) {
      const object = map.objects.find((row) => row.x === x && row.y === y);
      const block = map.blocks.some((row) => row.x === x && row.y === y);
      out.push({ key: `${x},${y}`, label: object ? object.kind.slice(0, 1) : block ? "阻" : "", block, monster: object?.kind === "monster" });
    }
  }
  return out;
});
const monster = computed(() => {
  const map = current.value;
  if (!map || !selected.value) return null;
  const [x, y] = selected.value.split(",").map((part) => Number(part));
  return map.objects.find((row) => row.kind === "monster" && row.x === x && row.y === y) ?? null;
});

onMounted(async () => {
  try {
    const view = await api<{ config: FogConfig | null; starting: FogConfig }>("/admin/draft/fog");
    config.value = view.config ?? view.starting;
    mapId.value = config.value.defaultMapId || config.value.maps[0]?.id || "";
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "地图加载失败";
  }
});

function addMap() {
  const id = `map_${config.value.maps.length + 1}`;
  config.value.maps.push({ id, displayName: `新地图 ${config.value.maps.length + 1}`, rows: 8, cols: 8, spawn: { x: 0, y: 0 }, blocks: [], objects: [] });
  mapId.value = id;
}

async function save() {
  saving.value = true;
  try {
    const view = await api<{ config: FogConfig }>("/admin/draft/fog", { method: "PUT", body: JSON.stringify(config.value) });
    config.value = view.config ?? config.value;
    ElMessage.success("迷雾地图已保存");
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "保存失败");
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.toolbar { display: flex; gap: 12px; align-items: center; }
.grid { display: grid; gap: 2px; margin-top: 16px; }
.cell { width: 36px; height: 36px; border: 1px solid #d9d3c7; background: #fff; }
.cell.block { background: #c8c2b6; }
.cell.monster { background: #f3d2c4; }
.cell.selected { outline: 2px solid #8a3b12; }
.actor { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; max-width: 360px; }
.error { color: #a33; }
</style>
