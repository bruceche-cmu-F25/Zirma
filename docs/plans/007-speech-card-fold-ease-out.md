# 007 — 说话卡收起时不再"拖一下才走"

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 缓动和时长
- **Estimated scope**: 1 个文件，改 1 行

## Problem

「说话卡」是 Zirma 主动对你说话时，从形象旁边长出来的那张卡（Mac 的形象窗口和 App 里都有）。它收起时用的是"先慢后快"的曲线：开头几乎不动，最后一下子缩回去。人看到的是"卡片愣了一下才走"。界面元素的离场应该一开始就有反应。

```css
/* packages/ui/src/speech/speech.css:22 — current */
.speech.folding { animation: speech-fold 240ms cubic-bezier(.55, 0, .75, .2) both; }
/* speech.css:28 */
@keyframes speech-fold { to { opacity: 0; transform: translate(var(--from)) scale(.12); } }
```

形象自己往下沉（`presence.css:50` 的 `sink`、`styles.css:1101` 的 `says-sink`）也用这条曲线，但那是角色动作，像受重力往下掉，先慢后快是对的，**不改**。

## Target

```css
/* speech.css:22 — target */
.speech.folding { animation: speech-fold 240ms var(--ease) both; }
```

- 只换曲线。时长 240ms 不能改：`speech/useSpeech.ts:12` 的 `FOLD_MS = 240` 要和它对齐（文件开头的注释写了「Timings match useSpeech.ts」）。
- `--ease` = `cubic-bezier(.23, 1, .32, 1)`。如果方案 005 还没做，形象窗口里没有 `--ease`，就直接写 `cubic-bezier(.23, 1, .32, 1)`。

## Repo conventions to follow

- 离场用快起慢停，和 `speech.css:77` 的形象跳一下 `speech-hop … cubic-bezier(.23, 1, .32, 1)` 是同一条曲线。

## Steps

1. 先看 `packages/ui/src/tokens.css` 里有没有 `--ease:`（方案 005 加的）。
   - 有：把 `speech.css:22` 的 `cubic-bezier(.55, 0, .75, .2)` 换成 `var(--ease)`。
   - 没有：换成 `cubic-bezier(.23, 1, .32, 1)`。
2. 别的都不动。

## Boundaries

- 不要改 240ms，也不要改 `useSpeech.ts`。
- 不要改 `speech-fold` 的关键帧（缩回到尾巴那里的方向是对的）。
- 不要动形象的 `sink`、`says-sink`、`says-lift`。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run dev:ui`，打开 http://127.0.0.1:5173/presence.html?demo（形象窗口的演示页，会自动播放几条示例通知），看每张卡收起的过程：
  - DevTools 的 Animations 面板调到 10%：收起一开始就在缩小、变淡，最后慢慢停在尾巴处，没有开头那一下停顿。
  - 收起后下一张卡能正常接上，说明时长没变。
- **Done when**: 收起曲线是快起慢停，时长仍是 240ms。
