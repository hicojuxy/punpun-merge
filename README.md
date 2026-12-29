# 🐾 合成大胖胖 · Punpun Merge

<p align="center">
  <a href="https://merge.punpunmaau.com">
    <img src="./assets/sticker.jpg" alt="合成大胖胖 Punpun Merge" width="210" />
  </a>
</p>

> **从一颗酥脆芝士冻干开始，Q 弹碰撞合成镇店之宝「巨无霸·胖胖本尊」！**  
> An original jelly-physics merge arcade game starring **Punpun (胖胖猫)**, built with pure HTML5 Canvas, custom sub-step soft-body squash physics, and procedural Web Audio synthesizer.

<p align="center">
  <a href="https://merge.punpunmaau.com">
    <img src="https://img.shields.io/badge/%F0%9F%8E%AE_%E5%9B%BD%E5%86%85%E6%89%8B%E6%9C%BA%2F%E7%94%B5%E8%84%91%E7%A7%92%E7%8E%A9-merge.punpunmaau.com-244536?style=for-the-badge" alt="在线即玩" />
  </a>
  <a href="https://hicojuxy.github.io/punpun-merge/">
    <img src="https://img.shields.io/badge/GitHub_Pages_%E9%95%9C%E5%83%8F-Backup-a34d36?style=for-the-badge" alt="GitHub Pages 镜像" />
  </a>
</p>

<p align="center">
  <a href="https://merge.punpunmaau.com">
    <img src="./assets/preview.png" alt="合成大胖胖 实机预览" width="88%" />
  </a>
</p>

---

## ✨ 游戏特色 (Highlights)

- **🍮 自研 8 子步果冻挤压物理 (Jelly Squash & Stretch)**：真实滚动摩擦、轻柔不倒翁回正力矩与水润果冻碰撞形变，每颗猫球都会自然眨眼、受惊（`>_<`）、流汗预警（`💧`）与开心眯眼笑（`^ω^`）。
- **🐱 11 阶「胖胖猫宇宙」图鉴 & 真猫彩蛋**：
  `芝士冻干` → `蜜桃毛线球` → `薄荷小鱼干` → `猫爪麻薯` → `奶盖团子猫` → `委屈煤球猫` → `三花麻薯猫` → `橘白小胖墩` → `纸箱打盹胖` → `墨镜酷胖哥` → **`👑 巨无霸·胖胖本尊`**（解锁真猫照片与特等铲屎官认证金印！）。
- **🌿 策略深度猫薄荷充能 & 两大救场道具**：
  - **🐾 猫爪拍拍 (`1`)**：点选任意挡路小球一爪拍成糖霜星尘（持有上限 3 个，可通过猫薄荷充能获取，且**每次使用任意道具后充能门槛翻倍**）；
  - **🪄 进化逗猫棒 (`2`)**：点选 **1~6 级**猫球原地升一阶引爆连锁（**7 级及以上球不可使用，整局限定 3 次，用完不再刷新**）。
- **🎮 三种玩法**：**经典**慢慢合；**每日挑战**每天一套固定的掉落顺序，和朋友比同一局；**三分钟冲刺**到点收工。换玩法时手上这局会自动存好。
- **⏪ 撤回一步 (`3`)**：手滑了可以退回上一次投放之前，每局一次。
- **🏅 十个小成就**和生涯统计，在图鉴里看。打开图鉴、换玩法时罐子会停住。
- **✨ 多球同时接触全消暴击**：当一颗球落入夹缝同时触碰两颗及以上相同等级的球时，整组同级球一次性全部消除并升一阶，腾出空间且享高倍多消加分！
- **🎵 零音频依赖 Web Audio 治愈合成器**：五声音阶随 Combo 连击自动升调，高阶合成自带软萌合成“喵呜~”滑音与移动端触感震动反馈。
- **📱💻 手机 + 电脑双端原生适配**：
  - **手机端**：`100dvh` 零滚动一屏流沉浸布局，手指按住任意高度滑动均可无遮挡看清顶部激光落点虚线；支持自动盘面存档，切后台随时续玩。
  - **电脑端**：奶油纸感工坊三栏街机工作台，支持鼠标悬停点击，也支持全键盘（`A`/`D`/`←`/`→` 瞄准 + `Space` 投放 + `1`/`2`/`3` 释放道具）。
- **📸 一键生成战绩明信片**：内置 Canvas 邮戳风明信片渲染器，随时保存你的高分认证卡片。

---

## 🚀 本地运行 (Local Preview)

零第三方依赖、零构建步骤，任意静态服务器即可直接运行：

```bash
git clone https://github.com/hicojuxy/punpun-merge.git
cd punpun-merge
python -m http.server 8000
# 浏览器访问 http://localhost:8000
```

---

## 🗂️ 目录结构

```text
punpun-merge/
├── index.html        # 双端响应式界面与弹窗骨架
├── styles.css        # 奶油纸感工坊 × 多巴胺硬边阴影样式
├── assets/           # 矢量图标与真猫「胖胖」图鉴彩蛋照片
└── js/
    ├── modes.js      # 玩法、每日掉落顺序与成就规则（test/ 里有测试，`npm test`）
    ├── config.js     # 11 阶角色参数、权重与物理常量
    ├── audio.js      # Web Audio API 治愈系程序化音效合成器
    ├── physics.js    # 8 子步刚体碰撞 + 果冻弹簧挤压求解器
    ├── renderer.js   # 高分屏离屏纹理缓存 + 实时动态五官特效渲染器
    └── main.js       # 主循环、双端操控、道具系统、自动存档与明信片生成
```

---

Made with 🐾 by [@hicojuxy](https://github.com/hicojuxy) · Inspired by real cat **Punpun (胖胖)**.
