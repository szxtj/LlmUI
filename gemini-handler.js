const OpenAI = require('openai');

class GeminiHandler {
    constructor() {
        this.client = null;
        this.initClient();
    }

    initClient() {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            console.warn('GEMINI_API_KEY environment variable not set');
            return;
        }

        this.client = new OpenAI({
            apiKey: apiKey,
            baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/"
        });
    }

    async chat(messages, options = {}) {
        if (!this.client) {
            throw new Error('Gemini API client not initialized. Please check your GEMINI_API_KEY.');
        }

        try {
            const requestOptions = {
                model: options.model || 'gemini-2.5-flash',
                messages: messages,
                stream: options.stream || false,
                temperature: options.temperature || 0.7,
                max_tokens: options.max_tokens || 6000
            };
            

            // Gemini 2.5 Flash 默认支持思考，使用 medium 推理强度
            // 注意：虽然启用了思考模式，但 Gemini API 不会返回思考过程内容
            requestOptions.reasoning_effort = 'medium';

            if (options.stream) {
                return await this.client.chat.completions.create(requestOptions);
            } else {
                const completion = await this.client.chat.completions.create(requestOptions);
                return completion.choices[0].message.content;
            }
        } catch (error) {
            console.error('Gemini API error:', error);
            
            
            throw error;
        }
    }

    async chatStream(messages, options = {}) {
        options.stream = true;
        const stream = await this.chat(messages, options);
        
        // 转换为统一的流格式
        return this.convertStream(stream);
    }

    async* convertStream(stream) {
        try {
            for await (const chunk of stream) {
                // 转换为统一的 SSE 格式
                const data = {
                    id: chunk.id,
                    object: chunk.object,
                    created: chunk.created,
                    model: chunk.model,
                    choices: chunk.choices
                };
                
                yield `data: ${JSON.stringify(data)}\n\n`;
            }
            yield 'data: [DONE]\n\n';
        } catch (error) {
            console.error('Stream conversion error:', error);
            throw error;
        }
    }

    isInitialized() {
        return this.client !== null;
    }
}

module.exports = new GeminiHandler();