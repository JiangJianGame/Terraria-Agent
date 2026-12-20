# Terraria-Agent
关于制作一个泰拉瑞亚游戏智能体的研究

## 启动

先在项目根目录创建 `.env`，并配置模型服务密钥：

```env
SILICONFLOW_API_KEY=你的_SiliconFlow_API_Key
```

安装依赖后，在第一个终端启动服务器：

```powershell
bun install
bun run start
```

再打开第二个终端，启动命令行客户端并输入用户 ID：

```powershell
bun run client
```

在客户端输入消息即可聊天：

- `/session`：列出当前服务端内存中的会话 ID 和首条消息预览。
- `/use <会话ID>`：切换到指定会话，后续消息会沿用该会话上下文。
- `/exit`：退出客户端。

服务器默认监听 `http://127.0.0.1:3000`。会话目前只保存在服务端内存中，服务端重启后会被清除。
