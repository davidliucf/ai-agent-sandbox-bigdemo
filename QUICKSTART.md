# AI Agent Sandbox - Quick Start

## What You'll See

This demo showcases an AI assistant with Python code execution capabilities running in an isolated Cloudflare container. The interface has three main components:

1. **Chat Interface**: Ask questions in natural language
2. **Code Execution Panel**: Watch Python code get generated and executed
3. **Container Inspector**: See files and processes in real-time

## Quick Setup (5 minutes)

### 1. Get API Credentials

You need Cloudflare AI API access:
- **Account ID**: Dashboard → Account → Account ID
- **API Key**: Dashboard → My Profile → API Tokens → Create Token

### 2. Configure Environment

Create `.dev.vars`:
```bash
CLOUDFLARE_ACCOUNT_ID=your-account-id-here
CLOUDFLARE_API_KEY=your-api-key-here
```

### 3. Install & Build

```bash
npm install
npm run build
```

### 4. Start Development Server

```bash
npm run dev
```

First run builds the Docker image (2-3 min). Then open `http://localhost:8787`

## Try These Prompts

**Quick Wins:**
- "Calculate 2 + 2"
- "Generate 10 random numbers"
- "What's the current Python version?"

**Data Visualization:**
- "Plot a sine wave"
- "Create a bar chart with sample data"
- "Show me a scatter plot"

**File Operations:**
- "Create a file called test.txt with hello world"
- "List all files in the workspace"

**Security Demo:**
- Click "Show Container" to see the isolated environment
- Watch files appear as code creates them
- See processes running inside the container

## What Makes This Secure?

- **Docker Isolation**: Each sandbox runs in its own container
- **Resource Limits**: CPU and memory caps enforced
- **Network Restrictions**: Limited external access
- **Auto-Cleanup**: Containers terminated after idle period
- **Separate Filesystems**: No access to host system

## Architecture

```
Browser (React UI)
    ↓ HTTP Request
Worker (Cloudflare Edge)
    ↓ AI Function Calling
Cloudflare AI (gpt-oss-120b)
    ↓ Python Code
Sandbox Container (Docker)
    ↓ Execution Results
Back to Browser
```

## Next Steps

- Try different prompts to see what the AI can do
- Click "Show Container" to inspect the sandbox state
- Experiment with data analysis tasks
- Deploy to production with `npm run deploy`

## Troubleshooting

**"No response from AI"**
- Check API credentials are correct
- Verify account has AI API access

**"Docker not running"**
- Ensure Docker Desktop is running
- Check Docker has 4GB+ RAM allocated

**"Build fails"**
- Run `npm install` in repo root first
- Try `npm run build` from `/Users/davidliu/Documents/sandbox-sdk-bigdemo`

## Learn More

- [Full README](./README.md)
- [Sandbox SDK Docs](https://developers.cloudflare.com/sandbox/)
- [Cloudflare AI Docs](https://developers.cloudflare.com/workers-ai/)
