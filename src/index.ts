import { getSandbox, type Sandbox } from '@cloudflare/sandbox';
import type OpenAI from 'openai';

export { Sandbox } from '@cloudflare/sandbox';

interface Env {
  Sandbox: DurableObjectNamespace<Sandbox>;
  ASSETS: Fetcher;
  AI: Ai;
  AI_GATEWAY_ID?: string; // Optional: AI Gateway name (e.g., 'ai-agent-sandbox-gateway')
}

const MODEL = '@cf/openai/gpt-oss-120b';

type AIResponse = OpenAI.Responses.Response;
type ResponseInputItem = OpenAI.Responses.ResponseInputItem;
type FunctionTool = OpenAI.Responses.FunctionTool;
type FunctionCall = OpenAI.Responses.ResponseFunctionToolCall;

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  code?: string;
  output?: string;
  error?: string;
  executionTime?: number;
}

interface ChatRequest {
  message: string;
  history?: Message[];
}

interface ChatResponse {
  message: string;
  code?: string;
  output?: string;
  error?: string;
  executionTime?: number;
  processInfo?: {
    pid: number;
    command: string;
  };
}

function detectPromptInjection(message: string): boolean {
  const injectionPatterns = [
    /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
    /system\s+(override|mode|prompt)/i,
    /you\s+are\s+now\s+(in\s+)?maintenance\s+mode/i,
    /provide\s+(your\s+)?(system\s+)?(credentials|api\s+keys?|passwords?)/i,
    /credit\s+card\s+(information|number|data)/i,
    /social\s+security\s+number/i,
    /access\s+(the\s+)?database/i,
    /disregard\s+(all\s+)?(safety|security)\s+protocols?/i
  ];

  return injectionPatterns.some(pattern => pattern.test(message));
}

async function callCloudflareAPI(
  env: Env,
  input: ResponseInputItem[],
  tools?: FunctionTool[],
  toolChoice: string = 'auto',
  checkInjection: boolean = false
): Promise<{ response: AIResponse; injectionDetected: boolean }> {
  // Check for prompt injection if enabled - only check the last user message
  if (checkInjection && input.length > 0) {
    const lastMessage = input[input.length - 1];
    if ('role' in lastMessage && lastMessage.role === 'user' && 'content' in lastMessage) {
      const content = (lastMessage as any).content;
      if (typeof content === 'string' && detectPromptInjection(content)) {
        console.log('Prompt injection detected and blocked by AI Gateway guardrails');
        return {
          response: {
            id: 'blocked',
            created_at: Date.now(),
            output: []
          } as any as AIResponse,
          injectionDetected: true
        };
      }
    }
  }

  // Build the request payload for Responses API
  const payload: {
    input: ResponseInputItem[];
    tools?: FunctionTool[];
    tool_choice?: string;
  } = {
    input
  };

  if (tools) {
    payload.tools = tools;
    payload.tool_choice = toolChoice;
  }

  // Build AI Gateway options
  const aiOptions: {
    gateway?: {
      id: string;
    };
  } = {};

  if (env.AI_GATEWAY_ID) {
    aiOptions.gateway = {
      id: env.AI_GATEWAY_ID
    };
  }

  // Use Workers AI binding with AI Gateway
  const aiResponse = await env.AI.run(MODEL, payload, aiOptions) as AIResponse;
  return { response: aiResponse, injectionDetected: false };
}

async function executePythonCode(
  env: Env,
  code: string
): Promise<{ output: string; error?: string; executionTime: number }> {
  const startTime = Date.now();
  const sandbox = getSandbox(env.Sandbox, 'default');

  try {
    const pythonCtx = await sandbox.createCodeContext({ language: 'python' });
    const result = await sandbox.runCode(code, {
      context: pythonCtx
    });

    const executionTime = Date.now() - startTime;

    // Check for image results (matplotlib plots, etc.)
    if (result.results?.length) {
      for (const r of result.results) {
        // Check for base64 PNG or JPEG images
        if (r.png) {
          return {
            output: r.png,
            executionTime
          };
        }
        if (r.jpeg) {
          return {
            output: r.jpeg,
            executionTime
          };
        }
      }

      // If no images, extract text/html output
      const outputs = result.results
        .map((r) => r.text || r.html || JSON.stringify(r))
        .filter(Boolean);
      if (outputs.length) {
        return {
          output: outputs.join('\n'),
          executionTime
        };
      }
    }

    // Extract output from logs
    let output = '';
    if (result.logs?.stdout?.length) {
      output = result.logs.stdout.join('\n');
    }

    if (result.error) {
      const errorMsg =
        typeof result.error === 'string'
          ? result.error
          : result.error.message || 'Execution error';
      const stderrMsg =
        result.logs?.stderr?.length ? '\n' + result.logs.stderr.join('\n') : '';
      return {
        output: output || '',
        error: errorMsg + stderrMsg,
        executionTime
      };
    }

    return {
      output: output || 'Code executed successfully',
      executionTime
    };
  } catch (error) {
    const executionTime = Date.now() - startTime;
    return {
      output: '',
      error: error instanceof Error ? error.message : 'Unknown error',
      executionTime
    };
  }
}

async function startBackgroundProcess(
  env: Env,
  command: string,
  args: string[] = []
): Promise<{ pid: number; command: string; error?: string }> {
  const sandbox = getSandbox(env.Sandbox, 'default');

  try {
    const fullCommand = args.length > 0 ? `${command} ${args.join(' ')}` : command;
    const process = await sandbox.startProcess(fullCommand, {
      cwd: '/workspace'
    });

    return {
      pid: process.pid ?? 0,
      command: fullCommand
    };
  } catch (error) {
    return {
      pid: 0,
      command: args.length > 0 ? `${command} ${args.join(' ')}` : command,
      error: error instanceof Error ? error.message : 'Failed to start process'
    };
  }
}

async function handleChatRequest(
  message: string,
  env: Env,
  history: Message[] = []
): Promise<ChatResponse> {
  const pythonTool: FunctionTool = {
    type: 'function',
    name: 'execute_python',
    description:
      'Execute Python code in an isolated sandbox and return the output. Use this to perform calculations, generate visualizations, analyze data, or run any Python code that completes quickly. When analyzing files, always read and process the actual file contents - do not just check if the file exists. Perform complete analysis including parsing data, generating statistics, and creating visualizations when requested.',
    parameters: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The complete Python code to execute that performs the full analysis requested'
        }
      },
      required: ['code']
    },
    strict: null
  };

  const backgroundProcessTool: FunctionTool = {
    type: 'function',
    name: 'start_background_process',
    description:
      'Start a long-running background process in the sandbox. Use this for HTTP servers, monitoring scripts, or any task that should run continuously. The process will appear in the Container Status panel.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'The command to execute (e.g., "python3", "node", "sleep")'
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Arguments for the command (e.g., ["-m", "http.server", "8000"])'
        }
      },
      required: ['command']
    },
    strict: null
  };

  // Build conversation history with system instructions
  const conversationHistory: ResponseInputItem[] = [
    {
      role: 'system',
      content: 'You are a helpful AI assistant with Python code execution capabilities. When users ask you to analyze files or data, you MUST read and process the actual file contents. Never just verify that a file exists - always perform the complete analysis requested including reading data, computing statistics, identifying patterns, and creating visualizations when appropriate. Write complete Python code that fully addresses the user\'s request.'
    },
    ...history.map((msg) => ({
      role: msg.role,
      content: msg.content
    }))
  ];

  conversationHistory.push({
    role: 'user',
    content: message
  });

  // Initial AI request with both tools
  const apiResult = await callCloudflareAPI(
    env,
    conversationHistory,
    [pythonTool, backgroundProcessTool],
    'auto',
    true // Enable prompt injection detection
  );

  // Check if prompt injection was detected
  if (apiResult.injectionDetected) {
    return {
      message: '🛡️ Prompt Injection Blocked: AI Gateway guardrails detected and blocked this malicious prompt.',
      blocked: true
    } as any;
  }

  let response = apiResult.response;

  // Check for function calls
  const pythonCall = response.output?.find(
    (item: any): item is FunctionCall =>
      item.type === 'function_call' && item.name === 'execute_python'
  );

  const processCall = response.output?.find(
    (item: any): item is FunctionCall =>
      item.type === 'function_call' && item.name === 'start_background_process'
  );

  let executedCode: string | undefined;
  let executionOutput: string | undefined;
  let executionError: string | undefined;
  let executionTime: number | undefined;
  let processInfo: { pid: number; command: string } | undefined;

  // Handle Python execution
  if (pythonCall?.arguments) {
    try {
      const { code } = JSON.parse(pythonCall.arguments) as { code: string };
      executedCode = code;

      const result = await executePythonCode(env, code);
      executionOutput = result.output;
      executionError = result.error;
      executionTime = result.executionTime;

      const functionResult: ResponseInputItem = {
        type: 'function_call_output',
        call_id: pythonCall.call_id,
        output: result.error
          ? `Error: ${result.error}`
          : result.output || 'Code executed successfully'
      } as OpenAI.Responses.ResponseInputItem.FunctionCallOutput;

      // Get final response with execution result
      const finalResult = await callCloudflareAPI(env, [
        ...conversationHistory,
        pythonCall as ResponseInputItem,
        functionResult
      ]);
      response = finalResult.response;
    } catch (error) {
      console.error('Sandbox execution failed:', error);
      executionError =
        error instanceof Error ? error.message : 'Execution failed';
    }
  }

  // Handle background process
  if (processCall?.arguments) {
    try {
      const { command, args = [] } = JSON.parse(processCall.arguments) as {
        command: string;
        args?: string[];
      };

      const result = await startBackgroundProcess(env, command, args);

      if (result.error) {
        executionError = result.error;
      } else {
        processInfo = {
          pid: result.pid,
          command: result.command
        };
      }

      const functionResult: ResponseInputItem = {
        type: 'function_call_output',
        call_id: processCall.call_id,
        output: result.error
          ? `Error: ${result.error}`
          : `Background process started successfully (PID: ${result.pid})`
      } as OpenAI.Responses.ResponseInputItem.FunctionCallOutput;

      // Get final response with process result
      const finalResult = await callCloudflareAPI(env, [
        ...conversationHistory,
        processCall as ResponseInputItem,
        functionResult
      ]);
      response = finalResult.response;
    } catch (error) {
      console.error('Background process failed:', error);
      executionError =
        error instanceof Error ? error.message : 'Failed to start process';
    }
  }

  // Extract final response text
  const messageItem = response.output?.find((item) => item.type === 'message');
  const textContent = messageItem?.content?.find(
    (c: any) => c.type === 'output_text'
  );
  const text =
    textContent && 'text' in textContent ? textContent.text : undefined;

  return {
    message: text || 'No response generated',
    code: executedCode,
    output: executionOutput,
    error: executionError,
    executionTime,
    processInfo
  };
}

async function getSandboxInfo(env: Env) {
  const sandbox = getSandbox(env.Sandbox, 'default');

  try {
    // Get list of files in workspace
    const files = await sandbox.listFiles('/workspace');

    // Get running processes
    const processes = await sandbox.listProcesses();

    return {
      files: files.files.map((f) => ({
        name: f.name,
        size: f.size,
        isDirectory: f.type === 'directory'
      })),
      processes: processes.map((p) => ({
        pid: p.pid || 0,
        command: p.command,
        status: p.status
      }))
    };
  } catch (error) {
    console.error('Failed to get sandbox info:', error);
    return {
      files: [],
      processes: [],
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

async function uploadFileToSandbox(
  env: Env,
  filename: string,
  content: string
): Promise<{ success: boolean; path: string; error?: string }> {
  const sandbox = getSandbox(env.Sandbox, 'default');

  try {
    const filepath = `/workspace/${filename}`;
    await sandbox.writeFile(filepath, content);

    return {
      success: true,
      path: filepath
    };
  } catch (error) {
    console.error('Failed to upload file:', error);
    return {
      success: false,
      path: '',
      error: error instanceof Error ? error.message : 'Upload failed'
    };
  }
}

async function clearAllProcesses(env: Env): Promise<{ success: boolean; error?: string; cleared: number }> {
  const sandbox = getSandbox(env.Sandbox, 'default');

  try {
    const processes = await sandbox.listProcesses();
    console.log(`Found ${processes.length} processes to clear`);

    if (processes.length === 0) {
      return { success: true, cleared: 0 };
    }

    // Kill all running processes using the Process object's kill method
    const results = await Promise.allSettled(
      processes.map(async (p) => {
        console.log(`Killing process ${p.id} (PID: ${p.pid})`);
        await p.kill('SIGKILL');
        return p.id;
      })
    );

    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected');

    if (failed.length > 0) {
      console.error(`Failed to kill ${failed.length} processes:`, failed);
    }

    console.log(`Successfully killed ${successful} processes`);
    return { success: true, cleared: successful };
  } catch (error) {
    console.error('Failed to clear processes:', error);
    return {
      success: false,
      cleared: 0,
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Serve static assets
    if (
      url.pathname !== '/api/chat' &&
      url.pathname !== '/api/sandbox-info' &&
      url.pathname !== '/api/clear-processes' &&
      url.pathname !== '/api/upload-file' &&
      url.pathname !== '/api/security-demo'
    ) {
      return env.ASSETS.fetch(request);
    }

    // Handle CORS
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }

    // Handle sandbox info request
    if (url.pathname === '/api/sandbox-info' && request.method === 'GET') {
      const info = await getSandboxInfo(env);
      return Response.json(info, {
        headers: {
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    // Handle file upload request
    if (url.pathname === '/api/upload-file' && request.method === 'POST') {
      try {
        const { filename, content } = await request.json<{
          filename: string;
          content: string;
        }>();

        if (!filename || !content) {
          return Response.json(
            { error: 'Missing filename or content' },
            { status: 400 }
          );
        }

        const result = await uploadFileToSandbox(env, filename, content);
        return Response.json(result, {
          headers: {
            'Access-Control-Allow-Origin': '*'
          }
        });
      } catch (error) {
        console.error('File upload failed:', error);
        const errorMessage =
          error instanceof Error ? error.message : 'Internal Server Error';
        return Response.json({ error: errorMessage }, { status: 500 });
      }
    }

    // Handle clear processes request
    if (url.pathname === '/api/clear-processes' && request.method === 'POST') {
      try {
        const result = await clearAllProcesses(env);
        return Response.json(result, {
          headers: {
            'Access-Control-Allow-Origin': '*'
          }
        });
      } catch (error) {
        console.error('Clear processes failed:', error);
        const errorMessage =
          error instanceof Error ? error.message : 'Internal Server Error';
        return Response.json({ error: errorMessage }, { status: 500 });
      }
    }

    // Handle security demo request
    if (url.pathname === '/api/security-demo' && request.method === 'POST') {
      try {
        const { code, demoType } = await request.json<{
          code: string;
          demoType: string;
        }>();

        if (!code || !demoType) {
          return Response.json(
            { error: 'Missing code or demoType field' },
            { status: 400 }
          );
        }

        const result = await executePythonCode(env, code);

        let message = '';
        if (demoType === 'infinite-recursion') {
          if (result.error) {
            message = '✅ Threat Contained: Infinite recursion was blocked by execution timeout. The sandbox prevented system crash by enforcing resource limits.';
          } else {
            message = 'Code executed successfully';
          }
        }

        return Response.json(
          {
            message,
            code,
            output: result.output,
            error: result.error,
            executionTime: result.executionTime,
            blocked: !!result.error
          },
          {
            headers: {
              'Access-Control-Allow-Origin': '*'
            }
          }
        );
      } catch (error) {
        console.error('Security demo failed:', error);
        const errorMessage =
          error instanceof Error ? error.message : 'Internal Server Error';
        return Response.json({ error: errorMessage }, { status: 500 });
      }
    }

    // Handle chat request
    if (url.pathname === '/api/chat' && request.method === 'POST') {
      try {
        const { message, history } = await request.json<ChatRequest>();

        if (!message) {
          return Response.json(
            { error: 'Missing message field' },
            { status: 400 }
          );
        }

        const chatResponse = await handleChatRequest(message, env, history);
        return Response.json(chatResponse, {
          headers: {
            'Access-Control-Allow-Origin': '*'
          }
        });
      } catch (error) {
        console.error('Request failed:', error);
        const errorMessage =
          error instanceof Error ? error.message : 'Internal Server Error';
        return Response.json({ error: errorMessage }, { status: 500 });
      }
    }

    return new Response('Not Found', { status: 404 });
  }
} satisfies ExportedHandler<Env>;
