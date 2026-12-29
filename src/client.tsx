import type { Context } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { Button, IconHubOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import base from '@xyflow/react/dist/base.css'
import css from './ui/canvas.css'
import reading from './ui/reading.css'
import { createCanvas } from './dsh/board.ts'
import { materialsAPI } from './dsh/library.ts'
import { pluginAPI } from './dsh/integration.ts'
import { registerChatActions } from './ui/ChatActions.tsx'
import { CanvasPanel } from './ui/CanvasPanel.tsx'
import { PaperPin } from './ui/PaperLinks.tsx'
import { Annotations } from './ui/Annotations.tsx'

export const name = 'adhdcanvas'
export const inject = ['slots', 'sessions', 'uiConversation', 'layout', 'uiWorkspace', 'workspaces', 'uiSession', 'modelDirectories']
const panel = 'adhdcanvas' as MainPanelId

export function apply(ctx: Context) {
  const canvas = createCanvas(ctx, panel)
  ctx.provide('adhdCanvas', { ...pluginAPI(canvas), ...materialsAPI(canvas) })
  ctx.effect(canvas.storage.start, 'Canvas storage')
  ctx.effect(() => canvas.reviews.dispose, 'Canvas checks')
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = '@scope (.ac-panel) {' + base + '}\n' + css + '\n' + reading
    document.head.append(style)
    return () => style.remove()
  }, 'Canvas styles')

  registerChatActions(ctx, canvas)
  ctx.slots.inject('shell.overlay', () => ctx.slots.register(
    { name: 'shell.overlay', id: name }, () => <><Annotations canvas={canvas} /><PaperPin canvas={canvas} /></>,
  ))
  ctx.slots.inject('main', () => ctx.slots.register(
    { name: 'main', key: panel }, () => <CanvasPanel canvas={canvas} />,
  ))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
    { name: 'sidebar.panellist', id: panel, label: 'Canvas', order: 5 },
    ({ size }) => <IconHubOutlineRegular size={size} />,
  ))
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
    { name: 'conversation.session.header.utilities', id: name, order: 15 },
    ({ sessionId }) => <Tooltip label="在 Canvas 中打开" portal side="bottom">
      <Button size="sm" aria-label="打开会话画布" onClick={() => canvas.open({ session: sessionId })}>
        <IconHubOutlineRegular size={16} />
      </Button>
    </Tooltip>,
  ))
}
