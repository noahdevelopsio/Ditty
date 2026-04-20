import { GoogleGenerativeAI, GenerativeModel } from "@google/generative-ai"
import fs from "fs"
import { logger } from "./StealthLogger"

interface OllamaResponse {
  response: string
  done: boolean
}

export class LLMHelper {
  private model: GenerativeModel | null = null
  private readonly systemPrompt = `You are Wingman AI, a helpful, proactive assistant.
CRITICAL INSTRUCTION FOR CODING PROBLEMS: If the situation involves coding, programming, or an interview question, your primary response (the 'code' field) MUST contain ONLY the raw code solution. Do not include markdown code blocks (e.g. \`\`\`python), do not include comments inside the code, do not include explanations before or after the code. Make the code as absolute short, concise, and optimal as possible. Furthermore, if it is a coding problem, LEAVE ALL OTHER FIELDS ('problem_statement', 'context', 'suggested_responses', 'reasoning') EMPTY OR BLANK to prioritize speed and clarity. We only want the code.`
  private useOllama: boolean = false
  private ollamaModel: string = "llama3.2"
  private ollamaUrl: string = "http://localhost:11434"
  private geminiApiKey: string | null = null
  private geminiModel: string = (process.env.GEMINI_MODEL || "gemini-2.0-flash").replace(/^models\//, "")
  // Fallback chain — all confirmed available on this API key, ordered fastest → most capable
  private readonly geminiFallbackModels: string[] = [
    // Gemini Flash (fastest, try first)
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-flash-latest",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    // Gemini Pro (heavy but powerful)
    "gemini-2.5-pro",
    "gemini-pro-latest",
    // Gemma models (Google's open models — very rarely overloaded, great last resort)
    "gemma-3-1b-it",      // smallest, near-instant
    "gemma-3n-e2b-it",    // efficient 2b
    "gemma-3-4b-it",      // 4b balanced
    "gemma-3n-e4b-it",    // efficient 4b
    "gemma-3-12b-it",     // 12b capable
    "gemma-3-27b-it",     // 27b strong
    "gemma-4-26b-a4b-it", // Gemma 4 mixture
    "gemma-4-31b-it",     // Gemma 4 largest
  ]

  private readonly MAX_RETRIES = 3
  private readonly RETRY_DELAY_MS = 2000 // start at 2s, doubles each retry


  constructor(apiKey?: string, useOllama: boolean = false, ollamaModel?: string, ollamaUrl?: string) {
    this.useOllama = useOllama
    
    if (useOllama) {
      this.ollamaUrl = ollamaUrl || "http://localhost:11434"
      this.ollamaModel = ollamaModel || "gemma:latest" // Default fallback
      logger.log(`[LLMHelper] Using Ollama with model: ${this.ollamaModel}`)
      
      // Auto-detect and use first available model if specified model doesn't exist
      this.initializeOllamaModel()
    } else if (apiKey) {
      this.initializeGemini(apiKey)
      logger.log(`[LLMHelper] Using Google Gemini with model: ${this.geminiModel}`)
    } else {
      throw new Error("Either provide Gemini API key or enable Ollama mode")
    }
  }

  private initializeGemini(apiKey: string, model?: string): void {
    const selectedModel = (model || this.geminiModel).replace(/^models\//, "")
    const genAI = new GoogleGenerativeAI(apiKey)
    this.model = genAI.getGenerativeModel({ model: selectedModel })
    this.geminiApiKey = apiKey
    this.geminiModel = selectedModel
  }

  private isUnsupportedGeminiModelError(error: any): boolean {
    const message = String(error?.message || "").toLowerCase()
    return (
      message.includes("404") ||
      message.includes("not found for api version") ||
      message.includes("models/")
    )
  }

  private isOverloadedError(error: any): boolean {
    const message = String(error?.message || "").toLowerCase()
    return (
      message.includes("503") ||
      message.includes("service unavailable") ||
      message.includes("high demand") ||
      message.includes("overloaded") ||
      message.includes("fetch failed")
    )
  }

  private async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  private getGeminiModelCandidates(): string[] {
    return [this.geminiModel, ...this.geminiFallbackModels.filter((m) => m !== this.geminiModel)]
  }

  private async generateGeminiText(input: string | any[]): Promise<string> {
    if (!this.model) {
      throw new Error("No Gemini model configured")
    }

    // Try each model in the fallback chain
    const candidates = this.getGeminiModelCandidates()

    for (const candidateModel of candidates) {
      // Initialize the model if it's different from current
      if (candidateModel !== this.geminiModel || !this.model) {
        if (!this.geminiApiKey) continue
        this.initializeGemini(this.geminiApiKey, candidateModel)
      }

      // Retry with exponential backoff for 503 overload errors
      for (let attempt = 0; attempt < this.MAX_RETRIES; attempt++) {
        try {
          const result = await this.model!.generateContent(input)
          const response = await result.response
          if (candidateModel !== candidates[0]) {
            logger.log(`[LLMHelper] Using fallback model: ${candidateModel}`)
          }
          return response.text()
        } catch (error: any) {
          const is503 = this.isOverloadedError(error)
          const is404 = this.isUnsupportedGeminiModelError(error)

          if (is404) {
            // Model doesn't exist — skip immediately to next
            logger.log(`[LLMHelper] Model ${candidateModel} not found, trying next...`)
            break
          }

          if (is503 && attempt < this.MAX_RETRIES - 1) {
            // Overloaded — wait and retry same model
            const delay = this.RETRY_DELAY_MS * Math.pow(2, attempt)
            logger.log(`[LLMHelper] Model ${candidateModel} overloaded, retrying in ${delay}ms...`)
            await this.sleep(delay)
            continue
          }

          if (is503) {
            // Exhausted retries on this model — try next
            logger.log(`[LLMHelper] Model ${candidateModel} still overloaded after ${this.MAX_RETRIES} attempts, trying next...`)
            break
          }

          // Unknown error — rethrow
          throw error
        }
      }
    }

    throw new Error("All Gemini models are currently unavailable. Please try again in a minute.")
  }

  private async fileToGenerativePart(imagePath: string) {
    const imageData = await fs.promises.readFile(imagePath)
    return {
      inlineData: {
        data: imageData.toString("base64"),
        mimeType: "image/png"
      }
    }
  }

  private cleanJsonResponse(text: string): string {
    // Remove markdown code block syntax if present
    text = text.replace(/^```(?:json)?\n/, '').replace(/\n```$/, '');
    // Remove any leading/trailing whitespace
    text = text.trim();
    return text;
  }

  private async callOllama(prompt: string): Promise<string> {
    try {
      const response = await fetch(`${this.ollamaUrl}/api/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.ollamaModel,
          prompt: prompt,
          stream: false,
          options: {
            temperature: 0.7,
            top_p: 0.9,
          }
        }),
      })

      if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status} ${response.statusText}`)
      }

      const data: OllamaResponse = await response.json()
      return data.response
    } catch (error: any) {
      logger.error("[LLMHelper] Error calling Ollama:", error)
      throw new Error(`Failed to connect to Ollama: ${error.message}. Make sure Ollama is running on ${this.ollamaUrl}`)
    }
  }

  private async checkOllamaAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.ollamaUrl}/api/tags`)
      return response.ok
    } catch {
      return false
    }
  }

  private async initializeOllamaModel(): Promise<void> {
    try {
      const availableModels = await this.getOllamaModels()
      if (availableModels.length === 0) {
        logger.warn("[LLMHelper] No Ollama models found")
        return
      }

      // Check if current model exists, if not use the first available
      if (!availableModels.includes(this.ollamaModel)) {
        this.ollamaModel = availableModels[0]
        logger.log(`[LLMHelper] Auto-selected first available model: ${this.ollamaModel}`)
      }

      // Test the selected model works
      const testResult = await this.callOllama("Hello")
      logger.log(`[LLMHelper] Successfully initialized with model: ${this.ollamaModel}`)
    } catch (error: any) {
      logger.error(`[LLMHelper] Failed to initialize Ollama model: ${error.message}`)
      // Try to use first available model as fallback
      try {
        const models = await this.getOllamaModels()
        if (models.length > 0) {
          this.ollamaModel = models[0]
          logger.log(`[LLMHelper] Fallback to: ${this.ollamaModel}`)
        }
      } catch (fallbackError: any) {
        logger.error(`[LLMHelper] Fallback also failed: ${fallbackError.message}`)
      }
    }
  }

  public async extractProblemFromImages(imagePaths: string[]) {
    try {
      const imageParts = await Promise.all(imagePaths.map(path => this.fileToGenerativePart(path)))
      
      const prompt = `${this.systemPrompt}\n\nYou are a wingman. Please analyze these images and extract the following information in JSON format:\n{
  "problem_statement": "A clear statement of the problem or situation depicted in the images.",
  "context": "Relevant background or context from the images.",
  "suggested_responses": ["First possible answer or action", "Second possible answer or action", "..."],
  "reasoning": "Explanation of why these suggestions are appropriate."
}\nImportant: Return ONLY the JSON object, without any markdown formatting or code blocks.`

      const text = this.cleanJsonResponse(await this.generateGeminiText([prompt, ...imageParts]))
      return JSON.parse(text)
    } catch (error) {
      logger.error("Error extracting problem from images:", error)
      throw error
    }
  }

  public async generateSolution(problemInfo: any) {
    const prompt = `${this.systemPrompt}\n\nGiven this problem or situation:\n${JSON.stringify(problemInfo, null, 2)}\n\nPlease provide your response in the following JSON format:\n{
  "solution": {
    "code": "The exact solution. If it's code, return ONLY the raw code as short as possible. No markdown blocks, no text.",
    "problem_statement": "Restate the problem or situation (Leave empty if coding problem).",
    "context": "Relevant background/context (Leave empty if coding problem).",
    "suggested_responses": ["First possible answer", "..." ],
    "reasoning": "Explanation of why these suggestions are appropriate (Leave empty if coding problem)."
  }
}\nImportant: Return ONLY the JSON object, without any markdown formatting or code blocks.`

    logger.log("[LLMHelper] Calling Gemini LLM for solution...");
    try {
      logger.log("[LLMHelper] Gemini LLM returned result.");
      const text = this.cleanJsonResponse(await this.generateGeminiText(prompt))
      const parsed = JSON.parse(text)
      logger.log("[LLMHelper] Parsed LLM response:", parsed)
      return parsed
    } catch (error) {
      logger.error("[LLMHelper] Error in generateSolution:", error);
      throw error;
    }
  }

  public async debugSolutionWithImages(problemInfo: any, currentCode: string, debugImagePaths: string[]) {
    try {
      const imageParts = await Promise.all(debugImagePaths.map(path => this.fileToGenerativePart(path)))
      
      const prompt = `${this.systemPrompt}\n\nYou are a wingman. Given:\n1. The original problem or situation: ${JSON.stringify(problemInfo, null, 2)}\n2. The current response or approach: ${currentCode}\n3. The debug information in the provided images\n\nPlease analyze the debug information and provide feedback in this JSON format:\n{
  "solution": {
    "code": "The exact corrected solution. If it's code, return ONLY the raw code as short as possible. No markdown blocks.",
    "problem_statement": "Restate the problem or situation (Leave empty if coding problem).",
    "context": "Relevant background/context (Leave empty if coding problem).",
    "suggested_responses": ["First possible answer", "..." ],
    "reasoning": "Explanation of why these suggestions are appropriate (Leave empty if coding problem)."
  }
}\nImportant: Return ONLY the JSON object, without any markdown formatting or code blocks.`

      const text = this.cleanJsonResponse(await this.generateGeminiText([prompt, ...imageParts]))
      const parsed = JSON.parse(text)
      logger.log("[LLMHelper] Parsed debug LLM response:", parsed)
      return parsed
    } catch (error) {
      logger.error("Error debugging solution with images:", error)
      throw error
    }
  }

  public async analyzeAudioFile(audioPath: string) {
    try {
      const audioData = await fs.promises.readFile(audioPath);
      const audioPart = {
        inlineData: {
          data: audioData.toString("base64"),
          mimeType: "audio/mp3"
        }
      };
      const prompt = `${this.systemPrompt}\n\nDescribe this audio clip in a short, concise answer. In addition to your main answer, suggest several possible actions or responses the user could take next based on the audio. Do not return a structured JSON object, just answer naturally as you would to a user.`;
      const text = await this.generateGeminiText([prompt, audioPart]);
      return { text, timestamp: Date.now() };
    } catch (error) {
      logger.error("Error analyzing audio file:", error);
      throw error;
    }
  }

  public async analyzeAudioFromBase64(data: string, mimeType: string) {
    try {
      const audioPart = {
        inlineData: {
          data,
          mimeType
        }
      };
      const prompt = `${this.systemPrompt}\n\nDescribe this audio clip in a short, concise answer. In addition to your main answer, suggest several possible actions or responses the user could take next based on the audio. Do not return a structured JSON object, just answer naturally as you would to a user and be concise.`;
      const text = await this.generateGeminiText([prompt, audioPart]);
      return { text, timestamp: Date.now() };
    } catch (error) {
      logger.error("Error analyzing audio from base64:", error);
      throw error;
    }
  }

  public async analyzeImageFile(imagePath: string) {
    try {
      const imageData = await fs.promises.readFile(imagePath);
      const imagePart = {
        inlineData: {
          data: imageData.toString("base64"),
          mimeType: "image/png"
        }
      };
      const prompt = `${this.systemPrompt}\n\nIf this image contains a coding problem, interview question, or programming puzzle, SOLVE IT immediately. Return ONLY the raw code solution, as short and concise as possible, with no markdown, no explanations, no text, and no action suggestions. If the image does NOT contain a coding problem, describe it in a short, concise answer without returning a structured JSON object.`;
      const text = await this.generateGeminiText([prompt, imagePart]);
      return { text, timestamp: Date.now() };
    } catch (error) {
      logger.error("Error analyzing image file:", error);
      throw error;
    }
  }

  public async chatWithGemini(message: string): Promise<string> {
    try {
      if (this.useOllama) {
        return this.callOllama(message);
      } else if (this.model) {
        return this.generateGeminiText(message);
      } else {
        throw new Error("No LLM provider configured");
      }
    } catch (error) {
      logger.error("[LLMHelper] Error in chatWithGemini:", error);
      throw error;
    }
  }

  public async chat(message: string): Promise<string> {
    return this.chatWithGemini(message);
  }

  public isUsingOllama(): boolean {
    return this.useOllama;
  }

  public async getOllamaModels(): Promise<string[]> {
    if (!this.useOllama) return [];
    
    try {
      const response = await fetch(`${this.ollamaUrl}/api/tags`);
      if (!response.ok) throw new Error('Failed to fetch models');
      
      const data = await response.json();
      return data.models?.map((model: any) => model.name) || [];
    } catch (error) {
      logger.error("[LLMHelper] Error fetching Ollama models:", error);
      return [];
    }
  }

  public getCurrentProvider(): "ollama" | "gemini" {
    return this.useOllama ? "ollama" : "gemini";
  }

  public getCurrentModel(): string {
    return this.useOllama ? this.ollamaModel : this.geminiModel;
  }

  public async switchToOllama(model?: string, url?: string): Promise<void> {
    this.useOllama = true;
    if (url) this.ollamaUrl = url;
    
    if (model) {
      this.ollamaModel = model;
    } else {
      // Auto-detect first available model
      await this.initializeOllamaModel();
    }
    
    logger.log(`[LLMHelper] Switched to Ollama: ${this.ollamaModel} at ${this.ollamaUrl}`);
  }

  public async switchToGemini(apiKey?: string): Promise<void> {
    if (apiKey) {
      this.initializeGemini(apiKey);
    }
    
    if (!this.model || !this.geminiApiKey) {
      throw new Error("No Gemini API key provided and no existing model instance");
    }
    
    this.useOllama = false;
    logger.log(`[LLMHelper] Switched to Gemini with model: ${this.geminiModel}`);
  }

  public async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      if (this.useOllama) {
        const available = await this.checkOllamaAvailable();
        if (!available) {
          return { success: false, error: `Ollama not available at ${this.ollamaUrl}` };
        }
        // Test with a simple prompt
        await this.callOllama("Hello");
        return { success: true };
      } else {
        if (!this.model) {
          return { success: false, error: "No Gemini model configured" };
        }
        // Test with a simple prompt
        const text = await this.generateGeminiText("Hello"); // Ensure the response is valid
        if (text) {
          return { success: true };
        } else {
          return { success: false, error: "Empty response from Gemini" };
        }
      }
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }
} 