<script setup lang="ts">
import { computed } from 'vue'
import { RotateCcw } from 'lucide-vue-next'
import { now } from './board'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { systemZone } from './timeZone'

const zone = defineModel<string>({ required: true })
const cities: Record<string, string> = {
  UTC: '协调世界时',
  'Asia/Shanghai': '北京、上海',
  'Asia/Hong_Kong': '香港',
  'Asia/Macau': '澳门',
  'Asia/Taipei': '台北',
  'Asia/Urumqi': '乌鲁木齐',
  'Asia/Tokyo': '东京',
  'Asia/Seoul': '首尔',
  'Asia/Singapore': '新加坡',
  'Asia/Kuala_Lumpur': '吉隆坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Ho_Chi_Minh': '胡志明市',
  'Asia/Saigon': '胡志明市',
  'Asia/Manila': '马尼拉',
  'Asia/Jakarta': '雅加达',
  'Asia/Kolkata': '新德里、加尔各答',
  'Asia/Calcutta': '新德里、加尔各答',
  'Asia/Kathmandu': '加德满都',
  'Asia/Katmandu': '加德满都',
  'Asia/Dubai': '迪拜',
  'Europe/London': '伦敦',
  'Europe/Dublin': '都柏林',
  'Europe/Paris': '巴黎',
  'Europe/Amsterdam': '阿姆斯特丹',
  'Europe/Berlin': '柏林',
  'Europe/Moscow': '莫斯科',
  'Europe/Rome': '罗马',
  'Europe/Madrid': '马德里',
  'Europe/Zurich': '苏黎世',
  'Europe/Istanbul': '伊斯坦布尔',
  'America/New_York': '纽约',
  'America/Chicago': '芝加哥',
  'America/Denver': '丹佛',
  'America/Los_Angeles': '洛杉矶、旧金山',
  'America/Toronto': '多伦多',
  'America/Vancouver': '温哥华',
  'America/Mexico_City': '墨西哥城',
  'America/Sao_Paulo': '圣保罗',
  'Africa/Cairo': '开罗',
  'Africa/Johannesburg': '约翰内斯堡',
  'Australia/Sydney': '悉尼',
  'Australia/Melbourne': '墨尔本',
  'Australia/Perth': '珀斯',
  'Pacific/Auckland': '奥克兰',
  'Pacific/Honolulu': '檀香山',
}
const aliases: Record<string, string> = {
  'Asia/Shanghai': '中国 广州 深圳 成都 重庆 杭州 北京时间 Beijing China',
  'Asia/Kolkata': '印度 India Calcutta',
  'Asia/Calcutta': '印度 India Kolkata',
  'America/New_York': '美国 美东 东部 EST EDT',
  'America/Los_Angeles': '美国 美西 太平洋 PST PDT San Francisco',
  'Europe/London': '英国 GMT',
  'Asia/Tokyo': '日本',
  'Asia/Seoul': '韩国',
}

function buildOptions() {
  const ids = Intl.supportedValuesOf?.('timeZone') ?? Object.keys(cities)
  const instant = Date.now()
  const options: (Choice & { offset: number; rank: number })[] = []
  for (const value of new Set([systemZone, 'UTC', zone.value, ...ids])) {
    const formatter = new Intl.DateTimeFormat('en', { timeZone: value, timeZoneName: 'longOffset' })
    const gmt = formatter.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value
    const suffix = gmt?.slice(3) || '+00:00'
    const [hours, minutes] = suffix.slice(1).split(':').map(Number)
    const offset = (hours * 60 + minutes) * (suffix[0] === '-' ? -1 : 1)
    const city = cities[value] || value.split('/').at(-1)!.replaceAll('_', ' ')
    const shortOffset = suffix.replace(/^([+-])0/, '$1')
    options.push({
      value,
      label: city + ' · UTC' + suffix,
      hint: value,
      keywords: [
        aliases[value],
        value.replaceAll('_', ' '),
        'UTC' + shortOffset,
        'GMT' + suffix,
        'GMT' + shortOffset,
      ].join(' '),
      tag: value === systemZone ? '系统' : undefined,
      offset,
      rank: value === systemZone ? 0 : value === 'UTC' ? 1 : cities[value] ? 2 : 3,
    })
  }
  return options.sort((a, b) => a.rank - b.rank || a.offset - b.offset)
}
const options = buildOptions()
const date = computed(() => new Intl.DateTimeFormat('zh-CN', { timeZone: zone.value, dateStyle: 'full' }))
const clock = computed(
  () => new Intl.DateTimeFormat('zh-CN', { timeZone: zone.value, timeStyle: 'medium', hour12: false }),
)
</script>

<template>
  <div class="zone-settings">
    <p>所有窗口的时间显示、日期筛选和任务计划共用这个时区。</p>
    <div class="zone-field">
      <div class="zone-heading">
        <span>城市或时区</span>
        <button class="plain" :disabled="zone === systemZone" @click="zone = systemZone">
          <RotateCcw :size="14" />使用系统时区
        </button>
      </div>
      <ChoiceMenu
        label="全局时区"
        kind="field"
        search-placeholder="搜索城市、时区或 UTC 偏移量"
        :value="zone"
        :options="options"
        @change="zone = $event"
      />
    </div>
    <div class="zone-preview">
      <span>当地时间</span>
      <strong>{{ clock.format(now) }}</strong>
      <span>{{ date.format(now) }}</span>
    </div>
    <p>切换时区后，每天、工作日和每周任务仍按当地的原定钟点执行。单次和间隔任务的执行时刻保持不变。</p>
  </div>
</template>

<style scoped>
.zone-settings {
  display: grid;
  gap: 22px;
  grid-template-columns: minmax(0, 1fr);
  color: var(--normal);
  font-size: 14px;
  line-height: 1.75;
}
.zone-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.zone-heading,
.zone-preview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.zone-heading {
  justify-content: space-between;
  font-weight: 500;
  color: var(--text);
}
.zone-field :deep(.choice-trigger.field) {
  font-size: 14px;
}
.zone-preview {
  border-block: 1px solid var(--border);
  padding-block: 18px;
}
.zone-preview strong {
  font-size: 21px;
  line-height: 1.4;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.zone-preview span:last-child {
  color: var(--muted);
}
</style>
