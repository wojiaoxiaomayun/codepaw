import type { Item, Prompt } from './board'

export type AsyncQuestion = { title: string; options?: string[] | null }

// Unlike item/tool/requestUserInput, these questions arrive as an ordinary
// agentMessage notification. The item id identifies the whole set of questions.
export function asyncPrompt(item: Item, turnId: string): Prompt | undefined {
  if (
    item.type !== 'agentMessage' ||
    item.delivery !== 'async' ||
    !item.id ||
    !turnId ||
    !Array.isArray(item.questions) ||
    !item.questions.length
  )
    return
  const questions = item.questions.flatMap((q, index) => {
    if (typeof q?.title !== 'string' || !q.title.trim()) return []
    const labels = Array.isArray(q.options) ? q.options.filter((v) => typeof v === 'string' && v.trim()) : []
    return [
      {
        id: JSON.stringify(['request_user_input_async', item.id, index]),
        question: q.title,
        options: [...new Set(labels)].map((label) => ({ label, description: '' })),
      },
    ]
  })
  if (!questions.length) return
  return {
    id: 'async:' + item.id,
    method: 'request_user_input_async',
    asyncTurnId: turnId,
    params: { itemId: item.id, questions },
  }
}

const open = '<send_user_message_question_reply>'
const close = '</send_user_message_question_reply>'

export function answerText(prompt: Prompt, values?: Record<string, string>) {
  const replies = prompt.params.questions?.map(({ id, question }) => ({
    questionItemId: id,
    question,
    answer: values ? values[id].trim() : '跳过',
  }))
  return [open, JSON.stringify(replies), close].join('\n')
}

// Keep the protocol envelope out of message bubbles, previews and history.
export function displayAnswer(text: string) {
  // Persisted replies may include a final newline after the closing tag.
  const envelope = text.trim()
  if (!envelope.startsWith(open) || !envelope.endsWith(close)) return text
  try {
    const replies = JSON.parse(envelope.slice(open.length, -close.length))
    if (
      Array.isArray(replies) &&
      replies.length &&
      replies.every(
        (r) =>
          typeof r?.answer === 'string' &&
          typeof r.question === 'string' &&
          typeof r.questionItemId === 'string',
      )
    )
      return replies.map((r) => (replies.length > 1 ? r.question + '\n' + r.answer : r.answer)).join('\n\n')
  } catch {
    // Ordinary messages may also include literal markup.
  }
  return text
}
