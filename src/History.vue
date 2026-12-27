<script setup lang="ts">
import { ref, nextTick } from 'vue'
import {
  Archive,
  ArchiveRestore,
  Pencil,
  Pin,
  Star,
  ArrowUpRight,
  ChevronRight,
  Folder,
  History,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-vue-next'
import {
  color,
  displayedHistory as history,
  shelf,
  marks,
  markThread,
  manageThread,
  fullText,
  searchStatus,
  message,
  type Thread,
  listing,
  nameOf,
  navigate,
  next,
  openThread,
  projectFilter,
  refresh,
  search,
  shortTime,
  titleOf,
} from './board'
defineProps<{ compact?: boolean }>()
const dialog = ref<HTMLDialogElement>()
const selection = ref<Thread>()
const action = ref<'rename' | 'archive' | 'unarchive'>('rename')
const title = ref('')
const busy = ref(false)
const error = ref('')
const labels = { rename: '重命名会话', archive: '归档会话', unarchive: '恢复会话' }
async function edit(t: Thread, mode: typeof action.value) {
  selection.value = t
  title.value = titleOf(t)
  action.value = mode
  error.value = ''
  await nextTick()
  dialog.value?.showModal()
  dialog.value?.querySelector('input')?.select()
}
async function save() {
  if (!selection.value || busy.value) return
  busy.value = true
  try {
    await manageThread(selection.value, action.value, title.value)
    dialog.value?.close()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section :class="['history', { compact }]">
    <div v-if="compact" class="row history-top">
      <History :size="16" />最近会话
      <button class="plain ml" @click="navigate('history', { project: projectFilter })">
        查看全部 <ChevronRight :size="14" />
      </button>
    </div>
    <div v-else class="row history-top">
      <label class="searchbar"
        ><Search :size="16" /><input
          v-model="search"
          autofocus
          :placeholder="fullText ? '搜索标题、提问和回复' : '搜索会话标题'" /><button
          v-if="search"
          @click="search = ''"
          title="清空"
        >
          <X /></button
      ></label>
      <button class="plain" :class="{ lit: fullText }" :aria-pressed="fullText" @click="fullText = !fullText">
        全文搜索
      </button>
      <button class="icon ml" title="刷新历史" @click="refresh()">
        <RefreshCw :class="{ spin: listing }" />
      </button>
    </div>
    <div v-if="!compact" class="row shelves">
      <button class="plain" :class="{ lit: shelf === 'all' }" @click="shelf = 'all'">全部</button>
      <button class="plain" :class="{ lit: shelf === 'favorites' }" @click="shelf = 'favorites'">
        <Star :size="14" />收藏
      </button>
      <button class="plain" :class="{ lit: shelf === 'archive' }" @click="shelf = 'archive'">
        <Archive :size="14" />已归档
      </button>
      <span v-if="searchStatus" class="ml truncate">{{ searchStatus }}</span>
    </div>
    <div v-if="!history.length" class="no-rows">
      <LoaderCircle v-if="listing" class="spin" :size="17" />
      <span>{{ listing ? '正在读取本地会话…' : search ? '没有匹配的会话' : '暂无历史会话' }}</span>
    </div>
    <div v-for="t in compact ? history.slice(0, 4) : history" :key="t.id" class="row history-row">
      <button
        class="history-item"
        :style="{ '--project': color(t.cwd) }"
        :title="titleOf(t) + '\n' + t.cwd"
        @click="shelf === 'archive' ? edit(t, 'unarchive') : openThread(t)"
      >
        <Pin v-if="marks.pins.has(t.id)" class="accent" :size="15" />
        <MessageSquare v-else class="subtle" :size="16" />
        <span class="truncate"
          >{{ titleOf(t) }}<small class="truncate" v-if="t.match">{{ t.match.snippet }}</small></span
        >
        <span class="row history-folder"
          ><Folder :size="14" style="color: var(--project)" /><span class="truncate">{{
            nameOf(t.cwd)
          }}</span></span
        >
        <time>{{ shortTime(t.updatedAt) }}</time>
        <ArrowUpRight v-if="compact" :size="15" />
      </button>
      <div v-if="!compact" class="row manage">
        <template v-if="shelf !== 'archive'">
          <button
            class="icon"
            :class="{ accent: marks.pins.has(t.id) }"
            :title="marks.pins.has(t.id) ? '取消置顶' : '置顶'"
            @click="markThread(t, 'pins')"
          >
            <Pin />
          </button>
          <button
            class="icon"
            :class="{ accent: marks.stars.has(t.id) }"
            :title="marks.stars.has(t.id) ? '取消收藏' : '收藏会话'"
            @click="markThread(t, 'stars')"
          >
            <Star :fill="marks.stars.has(t.id) ? 'currentColor' : 'none'" />
          </button>
          <button class="icon" title="重命名" @click="edit(t, 'rename')"><Pencil /></button>
          <button class="icon" title="归档" @click="edit(t, 'archive')"><Archive /></button>
        </template>
        <button v-else class="plain" @click="edit(t, 'unarchive')"><ArchiveRestore :size="15" />恢复</button>
      </div>
    </div>
    <button v-if="!compact && next" class="plain centered" :disabled="listing" @click="refresh(true)">
      {{ listing ? '读取中…' : '加载更多' }}
    </button>
    <dialog
      v-if="selection"
      ref="dialog"
      class="manage-dialog"
      @close="selection = undefined"
      @cancel="busy && $event.preventDefault()"
    >
      <form @submit.prevent="save">
        <h3>{{ labels[action] }}</h3>
        <input v-if="action === 'rename'" v-model="title" aria-label="会话名称" maxlength="120" required />
        <p v-else>
          {{ action === 'archive' ? '归档后可在「已归档」中恢复。' : '恢复后会话将重新出现在历史列表。' }}
        </p>
        <p v-if="action !== 'rename'" class="truncate">{{ title }}</p>
        <p v-if="error" role="alert" class="minus">{{ error }}</p>
        <div class="row">
          <button class="secondary ml" type="button" :disabled="busy" @click="dialog?.close()">取消</button>
          <button class="primary" :disabled="busy || (action === 'rename' && !title.trim())">
            {{ action === 'rename' ? '保存' : labels[action] }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.history-row {
  gap: 4px;
}
.history-item {
  min-width: 0;
  flex: 1;
}
.history:not(.compact) .history-item {
  grid-template-columns: 30px minmax(0, 1fr) minmax(80px, 20%) 75px;
  border: none;
  border-radius: var(--radius-menu);
  padding-block: 12px;
}
.history:not(.compact) .history-item > svg:first-child {
  width: 30px;
  height: 30px;
  padding: 7px;
  color: color-mix(in srgb, var(--project) 76%, var(--text));
  background: color-mix(in srgb, var(--project) 13%, transparent);
  border-radius: var(--radius-item);
}
.history:not(.compact) .history-row {
  padding-block: 3px;
  border-bottom: 1px solid var(--border);
}
.history-item small {
  display: block;
  margin-top: 5px;
  color: var(--muted);
  font-size: var(--type-label);
  font-weight: 400;
}
.manage {
  gap: var(--item-gap);
}
.manage svg {
  width: 15px;
  height: 15px;
}
.shelves {
  color: var(--muted);
  font-size: var(--type-label);
  margin-block: 18px 10px;
}
.shelves .plain {
  border-radius: var(--radius-pill);
  padding: 6px 12px;
}
.history-top .searchbar {
  min-width: 0;
}
.manage-dialog {
  width: min(420px, 90vw);
  padding: 22px;
  font-size: 14px;
}
.manage-dialog input {
  background: var(--raised);
  padding: 10px;
  border-radius: var(--radius-small);
  width: 100%;
  margin: 18px 0;
}
.manage-dialog p {
  margin: 16px 0;
}
@media (max-width: 960px) {
  .history:not(.compact) .history-item {
    grid-template-columns: 30px minmax(0, 1fr) 75px;
    gap: 6px;
  }
  .history:not(.compact) time {
    display: none;
  }
}
</style>
