import type { InjectionKey } from 'vue'

// Route a reply to its own conversation, even when multiple panes are visible.
export const addReplyToRole: InjectionKey<(text: string) => void> = Symbol('addReplyToRole')
