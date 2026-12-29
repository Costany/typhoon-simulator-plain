# 高空冷涡、温带手操与连续暖化转化

## Context

实现三项关联功能：能够生成并手动引导高空冷涡；允许温带气旋沿用同一方向干预；让温带气旋和冷涡在适宜环境下逐步转暖、转为热带系统，而不是只在分类阈值上瞬间换类。实现应延续仓库现有的降阶模型，不引入科研级三维动力学，并兼容旧存档。

## Analysis

- **Affected files**:
  - `dist/simulation.js`：系统类别/名称、初始化、阶段演变、强度与半径响应、选中系统释放。
  - `dist/cyclone-phase.js`：统一温带、亚热带、热带之间的持续时间、进度和连续结构权重。
  - `dist/weather-options.js`：温带/冷涡生成时初始半径选项。
  - `dist/weather.js`：生成映射、温带/冷涡方向干预入口、拖动及按钮状态。
  - `dist/index.html`、`dist/messages-en.js`：新增冷涡生成入口及中英文标签。
  - `dist/cloud-field.js`：把冷涡的有限上层冷异常接入现有二维湿场/环流参数化，使其不只是一个标签。
  - `dist/cloud-renderer.js`：保留温带系统的现有绿色环流显示，同时为选中并操控的系统提供清晰反馈。
  - `dist/steering.js`：仅在连续阶段权重需要调整深层引导时同步消费新权重；不为冷涡另造一套位移器。
  - `tests/cyclone-phase.test.mjs`（新增）、`tests/environment-regressions.test.mjs`、`tests/saves.test.mjs`、`tests/i18n.test.mjs`：生命周期、兼容和文案回归。
- **New files**：`tests/cyclone-phase.test.mjs`，覆盖冷涡/温带生命周期；本计划文件不属于运行时代码。
- **Dependencies**：沿用现有 ES modules、`node:test` 和现有 Simulation/云场耦合；无需新增外部库。`package.json` 只有 `npm test`，没有独立 build 脚本。
- **Complexity**：复杂（模型相位、交互和显示共享多个现有分类判断）。
- **Risk areas**：`isHighLatitudeSystem` 同时影响显示、系统计数、热带档案及操控；不能简单把它改成“可手操”。`transition` 已参与风圈、强度、云场和引导，应保持连续值语义并兼容旧值。ET 半径目前会向 650 km 目标收敛，可能抹掉生成时的尺寸。保存对象以原始系统字段序列化，新字段必须可缺省。

## 推荐架构

推荐继续使用 `kind: 'extratropical'`，增加可选 subtype（例如 `subtype: 'cold-vortex'`）及小量可选的冷核状态字段，而不是新增顶层 kind。冷涡仍复用温带系统的宽环流、风场和显示路径；subtype 负责初始冷核和标签。新增独立的 `isSteerableSystem(s)` 判断，允许温带气旋及冷涡手操，继续让 `isHighLatitudeSystem(s)` 表达现有分类/显示语义，避免误改热带统计、档案和渲染分支。

阶段模型继续以 `kind` 表示当前展示类别，但用现有 `transition`（温带/斜压成分）及 `subtropicality` / `warmCore` 等连续状态承载真实结构的渐变；目标阶段加有限持续时间和滞回。温带/冷涡转暖时，冷核强度随环境和对流逐渐衰减，暖核、亚热带混合度逐渐增加，再经过亚热带阶段转成 tropical disturbance。冷涡对环境的影响使用随系统移动、有限半径和有界幅度的降阶标量/局地权重；不增加显式高度层或三维求解器。保持全局 `env.upperCold` 作为环境背景控制，不把它覆盖成某个系统的状态。

## Phases

### Phase 1：定义冷涡与连续生命周期状态
- **Goal**：让冷涡和温带系统拥有可连续推进、可在不利条件下停滞/回退的阶段状态。
- **Files**：`dist/cyclone-phase.js`、`dist/simulation.js`、`tests/cyclone-phase.test.mjs`（新增）。
- **Steps**:
  - [ ] 增加冷涡 subtype 的初始化默认值和有界冷核状态；旧温带系统缺省 subtype 时维持原温带行为，旧 extratropical checkpoint 缺失字段时按既有 `transition` 默认值运行。
  - [ ] 将现有两段阶段判断协调成单一/明确的阶段更新流程：保留斜压—热带连续混合权重，用目标阶段持续小时数与滞回避免阈值抖动；温带/冷涡 → subtropical → disturbance 的顺序和过程可观察。
  - [ ] 令暖化和热带化条件共同影响冷核衰减、暖核/亚热带成分增长；对条件转差的情况回退进度或延长阶段，不进行立即往返换类。
  - [ ] 为阶段开始/完成设置低频、语言无关的事件记录，避免每个时间步重复通知；必要时保留来源 subtype 供状态说明，不将其当作当前分类。
- **Dependencies**：无。
- **Risks**：`transition` 被强度、风圈、风场、压力及 `steering.js` 使用；转换时不能将它一帧清零。阶段条件应沿用现有 SST、shear、humidity、front、convection、latitude 等简化诊断，不把环境条件解释为真实预报。
- **Done when**：单元测试证明冷核与暖核随条件有限速率演变、阶段进度可持续/回退且边界值有限；现有类别行为回归通过。

### Phase 2：接通生成、初始尺寸和方向干预
- **Goal**：让用户能创建冷涡并像温带气旋一样改变其移动方向，同时不影响反气旋及热带系统的现有交互规则。
- **Files**：`dist/weather-options.js`、`dist/weather.js`、`dist/simulation.js`、`dist/index.html`、`dist/messages-en.js`。
- **Steps**:
  - [ ] 在生成菜单增加“高空冷涡”选项，映射为 extratropical + subtype，不把 subtype 当作新的顶层 `kind`；为温带/冷涡生成路径提供清晰的 size options。
  - [ ] 修复/明确 ET 自定义半径的生命周期：`birthRadius` 与输入保持一致，尺寸趋向应尊重用户初始尺度并随连续相位平滑变化，而非在 ET 初始 `transition=1` 时无条件拉向固定 650 km。
  - [ ] 新增可手操判定并用于 `beginIntervention()`、`move()`、操控按钮可见性和 Simulation 的选中释放检查；温带/冷涡允许手操，反气旋保持不可操控（除非产品需求另行指定）。
  - [ ] 不改变 `isHighLatitudeSystem` 对类别显示、系统计数及热带档案排除的职责；明确地图选中后可进入操控、Escape/release 能退出。
- **Dependencies**：Phase 1 定义 subtype 与状态字段。
- **Risks**：目前生成菜单 slider 显示半径但 `spawnOptions()` 不给 extratropical 半径；`Simulation.add()` 还会重设温带半径默认值。所有初始值和 `birthRadius` 必须在初始化顺序中一致。温带标签仍不应误被归类为热带系统。
- **Done when**：温带及冷涡在交互层可选择、进入 Shift 操控、拖动改变 heading 且 release 可用；反气旋保持原限制；手动半径经过多个步长不会立刻塌回默认值。

### Phase 3：让冷涡进入现有云场和可见反馈
- **Goal**：冷涡具有受限但可见的冷核/斜压云场影响，且温暖转化过程在地图与检查面板中可辨认。
- **Files**：`dist/cloud-field.js`、`dist/cloud-renderer.js`、`dist/weather.js`、`dist/messages-en.js`；按需调整 `dist/steering.js`。
- **Steps**:
  - [ ] 在现有二维 `flow()`/上升诊断中消费冷涡 subtype 的有界冷核权重，形成冷涡附近的斜压/冷核云场倾向；复用当前湿度、锋面和对流门控，不直接画固定云带或云图贴图。
  - [ ] 让连续阶段权重与云场的温带/热带结构权重保持同一语义；转换到亚热带后继续使用现有 fine nest 分配机制，避免为所有宽广 ET 系统无条件创建昂贵网格。
  - [ ] 对被手操的温带/冷涡显示方向/选中反馈；保留现有绿色环流轮廓，同时修正 renderer 当前提前 `continue` 导致的 heading 反馈缺失。
  - [ ] 给生成菜单、当前冷涡标签和阶段事件添加英文翻译；必要时在检查摘要中显示“转暖/转化中”这类过程状态，不暴露未经校准的高度/气压层参数。
- **Dependencies**：Phase 1 连续状态、Phase 2 subtype 与交互就绪。
- **Risks**：`cloud-field.js` 是高成本全场求解路径。新增项应在现有每系统/每网格循环内使用少量标量运算，避免额外全场采样、创建额外精细网格或引入不受湿度约束的固定环形上升。
- **Done when**：固定 seed 下冷涡能改变局地二维云场诊断；不利环境下不会强制生成持续浓密云环；转换时云场形态连续，操控方向提示在温带系统上可见。

### Phase 4：兼容与回归验证
- **Goal**：证明新增 subtype 和相位字段可与旧 checkpoint/snapshot 共存，并且没有破坏既有类别、交互和翻译。
- **Files**：`tests/cyclone-phase.test.mjs`、`tests/environment-regressions.test.mjs`、`tests/saves.test.mjs`、`tests/i18n.test.mjs`；涉及的运行时代码文件。
- **Steps**:
  - [ ] 覆盖可生成冷涡的初始状态、冷核衰减、温带/冷涡转暖、经过亚热带进入 disturbance、条件恶化时阶段暂停/回退，以及防止阶段阈值抖动。
  - [ ] 覆盖温带与冷涡方向干预的模型/API 路径、反气旋仍不可操控、用户半径保持和有界性；确认 `isHighLatitudeSystem` 的显示/档案语义没被偷换。
  - [ ] 验证新系统 checkpoint/resume 后状态一致；用缺少 subtype/新增状态字段的旧格式系统记录恢复后可继续前进；不为纯可选字段提升存档版本。
  - [ ] 运行 `npm test`；对改动的 JavaScript 文件执行语法/模块导入检查，并检查 IDE diagnostics。仓库没有 build 脚本，不把不存在的 `npm run build` 当作验收命令。
- **Dependencies**：Phases 1–3。
- **Done when**：全套 `node --test tests/*.test.mjs` 通过，改动文件无语法/模块导入错误，IDE diagnostics 无新增错误，旧格式恢复与新增生命周期测试通过。

## Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| 把 `isHighLatitudeSystem` 直接改成允许操控 | 可能把显示、热带数量、档案、登陆判定等语义一起改变 | 新增独立的可操控谓词；逐个保留分类调用点原意，并做档案/渲染回归测试 |
| 新增独立顶层 `kind` | 全仓库 kind 分支、保存和渲染路径都需同步，容易出现冷涡被误当 tropical 或漏掉物理行为 | 冷涡作为 extratropical subtype；只有需要独立分类统计的明确需求才考虑新增 kind |
| 现有 phase flip 是离散的 | 转变时半径、云场和风圈可能跳变 | 先更新连续结构权重，再用持续时间/滞回切换展示 kind；所有消费者复用同一权重 |
| ET 默认半径会覆盖用户设置 | 可手操对象看起来仍无法控制尺度 | 校正 `Simulation.add()` 的初始化顺序及 ET 尺寸目标，测试多个小时后的半径漂移 |
| 给每个 ET 配置细网格 | 增大性能/内存，尤其全球多个宽环流时 | 继续限额分配 fine nests；只在进入现有 subtropical/tropical 细节阶段时申请 |
| 新字段被旧存档缺省遗漏 | 恢复后出现 NaN 或阶段无法推进 | 所有新增字段读取使用旧格式默认值，新增状态有界并覆盖旧 checkpoint 恢复 |

## Rollback Strategy

本计划不包含执行回滚或改动已有文件。实现阶段采用小步提交前验证；如某阶段不稳定，仅撤销该阶段新增的普通代码改动，不做未经用户许可的 git reset/revert 等回滚操作。保持保存版本不变并使用可选字段，可避免为了恢复旧存档格式做数据迁移。

## 重要边界

- 这是教学用途的降阶模拟：上层冷核是随系统移动的有限强度参数化状态，不是实际 500 hPa 涡度场或完整三维垂直运动。
- 环境暖化/热带化依赖简化的海温、湿度、切变、锋面和对流门控；不承诺气象预报精度。
- 当前 `upperCold` 是环境背景量，由锋面/冷空气诊断得到；冷涡局地冷核不能直接重写这个全局值。
- 存档的 `kind` 继续使用既有值；缺少新 subtype/state 的旧系统必须原样可恢复。
