<template>
  <div>
    <PageHeader title="飞剑传书" desc="补偿、福利和系统信都从这里发。玩家在游戏顶栏的传书里领取。全服信只存一份，玩家下次打开邮箱才收到。已领取的不能撤回。" />
    <SectionCard title="写一封" desc="先预览人数，确认后再发。同一个单号重复提交不会发第二封。">
      <FormRow label="类型" required>
        <el-radio-group v-model="form.category">
          <el-radio-button value="compensation">补偿 · 90 天</el-radio-button>
          <el-radio-button value="reward">奖励 · 30 天</el-radio-button>
          <el-radio-button value="activity">活动 · 30 天</el-radio-button>
          <el-radio-button value="system">系统 · 可无附件</el-radio-button>
        </el-radio-group>
      </FormRow>
      <FormRow label="标题" required>
        <el-input v-model="form.title" maxlength="40" show-word-limit placeholder="停机补偿" class="w656" />
      </FormRow>
      <FormRow label="正文" required>
        <el-input v-model="form.body" type="textarea" :rows="4" maxlength="800" show-word-limit placeholder="玩家打开传书时看到的话" class="w656" />
      </FormRow>
      <FormRow label="发给谁" required>
        <el-radio-group v-model="form.audience">
          <el-radio value="players">指定玩家</el-radio>
          <el-radio value="existing">全服，不含之后注册的新玩家</el-radio>
          <el-radio value="everyone">全服，之后进服的新玩家也能领</el-radio>
        </el-radio-group>
      </FormRow>
      <FormRow v-if="form.audience === 'players'" label="玩家" required note="最多 100 人">
        <el-select v-model="form.players" multiple filterable remote value-key="id" :remote-method="search" :loading="searching" class="w656" placeholder="输入账号或玩家 ID" :multiple-limit="100">
          <el-option v-for="player in found" :key="player.id" :label="player.username" :value="player" />
        </el-select>
      </FormRow>
      <FormRow label="有效期" note="补偿默认 90 天，其余 30 天，最长 180 天">
        <el-input-number v-model="form.expireDays" :min="1" :max="180" />
        <span>天</span>
      </FormRow>
      <FormRow label="原因" required>
        <el-select v-model="form.reason" class="w656" placeholder="选择原因">
          <el-option v-for="reason in reasons" :key="reason" :label="reason" :value="reason" />
        </el-select>
      </FormRow>
      <FormRow label="备注" required note="玩家看不到，只进发放记录">
        <el-input v-model="form.note" maxlength="200" show-word-limit class="w656" />
      </FormRow>
      <FormRow label="附件" :note="form.category === 'system' ? '系统信可以不带附件' : '最多 8 行。装备和功法书每行最多 20，灵石最多 100 万'">
        <el-table :data="form.attachments" size="small" class="w656">
          <el-table-column label="类型" width="140">
            <template #default="{ row }">
              <el-select v-model="row.kind">
                <el-option label="灵石" value="spirit_stone" />
                <el-option label="物品" value="item" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="内容" min-width="240">
            <template #default="{ row }">
              <el-select v-if="row.kind === 'item'" v-model="row.itemSlug" filterable placeholder="选择物品" class="full">
                <el-option v-for="item in catalog" :key="item.slug" :label="`${item.displayName}（${kindName(item.kind)}）`" :value="item.slug" />
              </el-select>
              <span v-else>灵石</span>
            </template>
          </el-table-column>
          <el-table-column label="数量" width="150">
            <template #default="{ row }">
              <el-input-number v-model="row.quantity" :min="1" :max="row.kind === 'spirit_stone' ? 1000000 : 9999" />
            </template>
          </el-table-column>
          <el-table-column width="70">
            <template #default="{ $index }">
              <el-button link type="danger" @click="form.attachments.splice($index, 1)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button :disabled="form.attachments.length >= 8" @click="form.attachments.push({ kind: 'spirit_stone', itemSlug: '', quantity: 100 })">加一行</el-button>
      </FormRow>
      <FormRow label=" ">
        <el-button :loading="previewing" @click="preview">预览人数</el-button>
        <el-button type="primary" :loading="sending" @click="confirmSend">发送</el-button>
        <span v-if="previewText">{{ previewText }}</span>
      </FormRow>
    </SectionCard>

    <SectionCard title="已发送" desc="全服信的「已投递」是已经打开过邮箱的人。停止后，还没收到的人不会再收到。撤回只收回还没领的。">
      <el-table :data="rows" v-loading="loading" size="small">
        <el-table-column label="时间" width="170">
          <template #default="{ row }">{{ formatTime(row.sentAt) }}</template>
        </el-table-column>
        <el-table-column prop="categoryName" label="类型" width="80" />
        <el-table-column prop="title" label="标题" min-width="140" />
        <el-table-column prop="summary" label="附件" min-width="180" />
        <el-table-column prop="audienceName" label="对象" min-width="180" />
        <el-table-column label="投递 / 已领 / 未领" width="150">
          <template #default="{ row }">{{ row.delivered }} / {{ row.claimed }} / {{ row.waiting }}</template>
        </el-table-column>
        <el-table-column prop="operator" label="操作人" width="100" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">{{ row.status === "stopped" ? "已停止" : "发放中" }}</template>
        </el-table-column>
        <el-table-column label="操作" width="180">
          <template #default="{ row }">
            <el-button link :disabled="row.status === 'stopped'" @click="stop(row)">停止</el-button>
            <el-button link type="danger" @click="revoke(row)">撤回未领</el-button>
          </template>
        </el-table-column>
      </el-table>
    </SectionCard>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { onMounted, reactive, ref, watch } from "vue";
import { api } from "../../api";
import FormRow from "../../components/FormRow.vue";
import PageHeader from "../../components/PageHeader.vue";
import SectionCard from "../../components/SectionCard.vue";

type Player = { id: string; username: string };
type CatalogItem = { slug: string; displayName: string; kind: string };
type Attachment = { kind: "spirit_stone" | "item"; itemSlug: string; quantity: number };
type Campaign = {
  id: string;
  title: string;
  summary: string;
  audienceName: string;
  status: string;
  delivered: number;
  claimed: number;
  waiting: number;
  sentAt: string;
  operator: string | null;
  categoryName: string;
};

const reasons = ["补偿 · 奖励未到账", "补偿 · 服务器故障", "活动奖励", "测试", "其他"];
const defaultDays: Record<string, number> = { compensation: 90, reward: 30, activity: 30, system: 30 };
const catalog = ref<CatalogItem[]>([]);
const rows = ref<Campaign[]>([]);
const found = ref<Player[]>([]);
const loading = ref(false);
const searching = ref(false);
const previewing = ref(false);
const sending = ref(false);
const previewText = ref("");
/** 线上后台是 http，浏览器不提供 crypto.randomUUID。请求号只求不重复。 */
function newRequestId(): string {
  const random = globalThis.crypto?.randomUUID;
  if (typeof random === "function") return random.call(globalThis.crypto);
  return `mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

const requestId = ref(newRequestId());
const form = reactive({
  category: "compensation",
  title: "",
  body: "",
  audience: "players",
  players: [] as Player[],
  expireDays: 90,
  reason: "",
  note: "",
  attachments: [{ kind: "spirit_stone", itemSlug: "", quantity: 100 }] as Attachment[],
});

watch(
  () => form.category,
  (category) => {
    form.expireDays = defaultDays[category] ?? 30;
  },
);

onMounted(async () => {
  const [items, list] = await Promise.all([api<{ items: CatalogItem[] }>("/admin/mails/catalog"), api<{ rows: Campaign[] }>("/admin/mails")]);
  catalog.value = items.items;
  rows.value = list.rows;
});

function kindName(kind: string): string {
  return ({ equipment: "装备", material: "材料", pill: "丹药", skill_book: "功法书" } as Record<string, string>)[kind] ?? kind;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function search(query: string) {
  searching.value = true;
  try {
    found.value = await api<Player[]>(`/admin/grants/players?q=${encodeURIComponent(query)}`);
  } finally {
    searching.value = false;
  }
}

function payload() {
  return {
    category: form.category,
    title: form.title,
    body: form.body,
    audience: form.audience,
    playerIds: form.players.map((player) => player.id),
    expireDays: form.expireDays,
    reason: form.reason,
    note: form.note,
    requestId: requestId.value,
    attachments: form.attachments
      .filter((row) => row.kind === "spirit_stone" || row.itemSlug)
      .map((row) => (row.kind === "spirit_stone" ? { kind: row.kind, quantity: row.quantity } : { kind: row.kind, itemSlug: row.itemSlug, quantity: row.quantity })),
  };
}

async function preview() {
  previewing.value = true;
  try {
    const result = await api<{ playerCount: number; includesNewPlayers: boolean; audienceName: string; summary: string }>("/admin/mails/preview", {
      method: "POST",
      body: JSON.stringify(payload()),
    });
    previewText.value = result.includesNewPlayers
      ? `${result.audienceName}。现在有 ${result.playerCount} 人，之后注册的新玩家在过期前也能收到。附件：${result.summary}`
      : `${result.audienceName}，${result.playerCount} 人。附件：${result.summary}`;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "预览失败");
  } finally {
    previewing.value = false;
  }
}

async function confirmSend() {
  sending.value = true;
  try {
    const look = await api<{ playerCount: number; includesNewPlayers: boolean; audienceName: string; summary: string; expireAt: string }>("/admin/mails/preview", {
      method: "POST",
      body: JSON.stringify(payload()),
    });
    const extra = look.includesNewPlayers ? `现在 ${look.playerCount} 人，之后的新玩家也能领。` : `发给 ${look.playerCount} 人。`;
    await ElMessageBox.confirm(`「${form.title}」${extra}\n附件：${look.summary}\n过期：${formatTime(look.expireAt)}`, "确认发送传书", { type: "warning" });
    await api("/admin/mails", { method: "POST", body: JSON.stringify(payload()) });
    ElMessage.success("已发送");
    requestId.value = newRequestId();
    previewText.value = "";
    rows.value = (await api<{ rows: Campaign[] }>("/admin/mails")).rows;
  } catch (error) {
    if (error === "cancel" || error === "close") {
      return;
    }
    ElMessage.error(error instanceof Error ? error.message : "发送失败");
  } finally {
    sending.value = false;
  }
}

async function reload() {
  loading.value = true;
  try {
    rows.value = (await api<{ rows: Campaign[] }>("/admin/mails")).rows;
  } finally {
    loading.value = false;
  }
}

async function stop(row: Campaign) {
  await ElMessageBox.confirm(`停止后，还没收到「${row.title}」的玩家不会再收到。已经在邮箱里的不受影响。`, "停止发放");
  await api(`/admin/mails/${row.id}/stop`, { method: "POST" });
  ElMessage.success("已停止继续发放");
  await reload();
}

async function revoke(row: Campaign) {
  await ElMessageBox.confirm(`撤回「${row.title}」里还没领取的附件，并停止继续发放。已经领进背包的不动。`, "撤回未领取", { type: "warning" });
  const result = await api<{ revoked: number }>(`/admin/mails/${row.id}/revoke`, { method: "POST" });
  ElMessage.success(`收回了 ${result.revoked} 封还没领的传书`);
  await reload();
}
</script>

<style scoped>
.w656 {
  width: min(656px, 100%);
}
.full {
  width: 100%;
}
</style>
