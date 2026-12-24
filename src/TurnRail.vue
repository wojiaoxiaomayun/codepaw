<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Ellipsis, LoaderCircle } from 'lucide-vue-next'
import type { Item } from './board'
import { promptOnly, userImages } from './messageContent'

const props = defineProps<{
  turns: { item: Item; index: number }[]
  current: number
  more: boolean
  loading: boolean
}>()
const emit = defineEmits<{ jump: [index: number]; older: [] }>()
const rail = ref<HTMLDivElement>()
const marks = ref<HTMLDivElement>()
const hovered = ref(-1)
const previewY = ref(0)
const tooltip = computed(() => {
  const item = props.turns[hovered.value]?.item
  if (!item) return
  const images = userImages(item)
  const text = promptOnly(item).slice(0, 260)
  return { text: text || (images.length ? '图片附件' : '会话或文件引用'), image: images[0]?.src }
})

// A very long thread can have more turns than fit in the pane. Keep the
// ticks at a usable size and let this strip scroll independently.
// One virtual row includes the gap after its button.
const step = 15
const start = ref(0),
  count = ref(40)
const ticks = computed(() => props.turns.slice(start.value, start.value + count.value))
function update() {
  // A queued scroll event can arrive after the rail was unmounted.
  const el = marks.value
  if (!el) return
  start.value = Math.max(0, Math.floor(el.scrollTop / step) - 2)
  count.value = Math.ceil(el.clientHeight / step) + 5
  hovered.value = -1
}
function reveal(i: number) {
  const el = marks.value!
  const y = i * step
  if (y < el.scrollTop || y + step > el.scrollTop + el.clientHeight) {
    el.scrollTop = y + step / 2 - el.clientHeight / 2
    update()
  }
}
function show(e: Event, i: number) {
  const button = e.currentTarget as HTMLElement
  if (e.type === 'focus' && !button.matches(':focus-visible')) return
  const row = button.getBoundingClientRect()
  const box = rail.value!.getBoundingClientRect()
  const margin = Math.min(box.height / 2, 61)
  previewY.value = Math.max(margin, Math.min(box.height - margin, row.top + row.height / 2 - box.top))
  hovered.value = i
}
function jump(index: number) {
  hovered.value = -1
  emit('jump', index)
}
async function move(i: number) {
  if (i < 0 || i >= props.turns.length) return
  reveal(i)
  await nextTick()
  marks.value?.querySelector<HTMLButtonElement>('[data-turn="' + i + '"]')?.focus({ preventScroll: true })
}
const resize = new ResizeObserver(() => {
  update()
  reveal(props.current)
})
onMounted(() => {
  resize.observe(marks.value!)
  update()
  reveal(props.current)
})
watch(
  () => props.current,
  (i) => reveal(i),
  { flush: 'post' },
)
onBeforeUnmount(() => resize.disconnect())
</script>

<template>
  <div class="turn-rail" role="navigation" aria-label="对话导航" ref="rail" @mouseleave="hovered = -1">
    <button v-if="more" class="turn-more" title="加载更早的对话" :disabled="loading" @click="emit('older')">
      <LoaderCircle v-if="loading" class="spin" :size="12" />
      <Ellipsis v-else :size="14" />
    </button>
    <div class="turn-marks" ref="marks" @scroll.passive="update" @keydown.esc.stop="hovered = -1">
      <div
        class="item-list"
        :style="{
          height: turns.length * step + 'px',
          paddingTop: start * step + 'px',
          '--turn-step': step + 'px',
        }"
      >
        <button
          v-for="(turn, n) in ticks"
          :key="turn.item.id"
          class="turn-tick"
          :data-turn="start + n"
          :tabindex="start + n === current ? 0 : -1"
          :aria-current="start + n === current ? 'location' : undefined"
          :aria-label="'跳到第 ' + (start + n + 1) + ' 条提问'"
          @mouseenter="show($event, start + n)"
          @focus="show($event, start + n)"
          @blur="hovered = -1"
          @keydown.up.prevent="move(start + n - 1)"
          @keydown.down.prevent="move(start + n + 1)"
          @keydown.home.prevent="move(0)"
          @keydown.end.prevent="move(turns.length - 1)"
          @click="jump(turn.index)"
        />
      </div>
    </div>
    <div v-if="tooltip" class="turn-preview" :style="{ top: previewY + 'px' }" role="tooltip">
      <img
        v-if="tooltip.image"
        :key="tooltip.image"
        :src="tooltip.image"
        alt=""
        @error="($event.target as HTMLImageElement).hidden = true"
      />
      <span>{{ tooltip.text }}</span>
    </div>
  </div>
</template>
