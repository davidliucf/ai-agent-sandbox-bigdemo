# AI Agent Sandbox Demo

An interactive demo showcasing the Cloudflare Sandbox SDK with AI-powered code execution. This example demonstrates:

- **AI-powered code generation** using Cloudflare's gpt-oss-120b model
- **Secure Python code execution** in isolated containers
- **Real-time container introspection** (files, processes)
- **Beautiful chat interface** for natural language interaction
- **Code visualization** with syntax highlighting and output rendering

## Features

### 🤖 AI Assistant
Ask the AI to perform tasks and it will generate and execute Python code:
- "Plot a sine wave"
- "Calculate the first 10 Fibonacci numbers"
- "Generate a random dataset and show statistics"
- "Create a bar chart of sample data"

### 🔒 Security Visualization
The sidebar shows real-time container status:
- **Files** created in `/workspace`
- **Running processes** in the container
- **Security features** enforced (isolation, resource limits)

### ⚡ Live Execution
Watch code execute in real-time:
- See the generated Python code
- View execution output
- Monitor execution time
- Track errors with stack traces

## Prerequisites

1. **Cloudflare Account** with AI API access
2. **API Credentials**:
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_API_KEY`
3. **Docker** running locally (for development)

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Create a `.dev.vars` file in this directory:

```bash
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_API_KEY=your-api-key
```

To get your credentials:
- Account ID: [Cloudflare Dashboard](https://dash.cloudflare.com/) → Account → Account ID
- API Key: Dashboard → My Profile → API Tokens → Create Token

### 3. Build the Frontend

```bash
npm run build
```

This creates the static assets in `dist/` that will be served by the Worker.

### 4. Start Development Server

```bash
npm run dev
```

The first run will build the Docker container (2-3 minutes). Subsequent runs are faster.

### 5. Open in Browser

Navigate to `http://localhost:8787` and start chatting with the AI agent!

## Example Prompts

Try these prompts to see the demo in action:

**Mathematics & Calculations:**
- "Calculate the first 20 Fibonacci numbers"
- "Find all prime numbers between 1 and 100"
- "Solve the quadratic equation x^2 - 5x + 6 = 0"

**Data Visualization:**
- "Plot a sine and cosine wave on the same graph"
- "Create a bar chart of programming language popularity"
- "Generate a scatter plot with random data"

**Data Analysis:**
- "Generate 1000 random numbers and show their distribution statistics"
- "Create a sample dataset and calculate mean, median, and standard deviation"

**File Operations:**
- "Create a file with sample data and read it back"
- "Write a JSON file with configuration data"

## How It Works

### Architecture

```
User Browser
    ↓
Cloudflare Worker (API)
    ↓
AI Model (gpt-oss-120b) ─→ Generates Python Code
    ↓
Sandbox Container ─→ Executes Code Securely
    ↓
Results ─→ Back to User
```

### Backend Flow

1. User sends message to `/api/chat`
2. Worker calls Cloudflare AI API with function calling
3. AI decides to execute Python code
4. Worker sends code to Sandbox container
5. Container executes code in isolated environment
6. Results streamed back to frontend

### Frontend Components

- **Chat Interface**: React-based UI with message history
- **Code Display**: Syntax-highlighted code blocks
- **Output Rendering**: Formatted stdout/stderr
- **Container Panel**: Live filesystem and process view

## Container Isolation

The sandbox provides multiple layers of security:

- **Docker Isolation**: Each sandbox runs in its own container
- **Network Restrictions**: Limited network access
- **Resource Limits**: CPU and memory caps enforced
- **Filesystem Isolation**: Separate workspace per sandbox
- **Auto-cleanup**: Containers terminated after idle period

## Deployment

### Deploy to Cloudflare

```bash
npm run deploy
```

After deployment, update your environment variables in the dashboard:
1. Go to Workers & Pages
2. Select your worker
3. Settings → Variables
4. Add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_KEY`

### Production Considerations

- The demo uses the default sandbox which persists across requests
- For production, use unique sandbox IDs per user/session
- Consider rate limiting for AI API calls
- Monitor container usage and costs
- Add authentication for public deployments

## Customization

### Change AI Model

Edit [src/index.ts](src/index.ts:8) to use a different model:

```typescript
const MODEL = '@cf/meta/llama-3.1-8b-instruct'; // or another model
```

### Add More Languages

The Sandbox SDK supports multiple languages. Modify the function tool definition to support Node.js or TypeScript:

```typescript
const nodeTool: FunctionTool = {
  type: 'function',
  name: 'execute_nodejs',
  description: 'Execute Node.js code',
  parameters: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'Node.js code to execute' }
    },
    required: ['code']
  },
  strict: null
};
```

### Customize UI

The frontend is built with React and vanilla CSS. Edit:
- [src/app.tsx](src/app.tsx) for UI components
- [src/styles.css](src/styles.css) for styling

## Troubleshooting

**Docker build fails:**
- Ensure Docker is running
- Check Docker has sufficient resources (4GB+ RAM recommended)

**AI API errors:**
- Verify your API credentials are correct
- Check account has AI API access enabled
- Ensure account has sufficient credits

**Container execution timeout:**
- Some operations may take time (e.g., installing packages)
- Default timeout is 30 seconds, can be adjusted in code

**Build errors:**
- Run `npm install` to ensure dependencies are installed
- Try `npm run build` manually to check for frontend errors

## Learn More

- [Sandbox SDK Documentation](https://developers.cloudflare.com/sandbox/)
- [Cloudflare AI Documentation](https://developers.cloudflare.com/workers-ai/)
- [Durable Objects Documentation](https://developers.cloudflare.com/durable-objects/)

## License

MIT
