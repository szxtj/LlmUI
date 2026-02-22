const OpenAI = require('openai');

class ZhipuHandler {
    constructor() {
        this.client = null;
    }

    initClient(apiKey) {
        if (!apiKey) {
            console.warn('Zhipu API key not provided');
            this.client = null;
            return;
        }

        this.client = new OpenAI({
            apiKey,
            baseURL: 'https://open.bigmodel.cn/api/paas/v4/'
        });
    }

    updateApiKey(apiKey) {
        this.initClient(apiKey);
    }

    async chat(messages, options = {}) {
        if (!this.client) {
            throw new Error('Zhipu API client not initialized. Please configure API Key.');
        }

        const requestOptions = {
            model: options.model || 'glm-4.7-flash',
            messages,
            stream: options.stream || false,
            temperature: options.temperature ?? 0.7,
            max_tokens: options.max_tokens ?? 6000,
            thinking: options.thinking || { type: 'enabled' }
        };

        if (options.stream) {
            return await this.client.chat.completions.create(requestOptions);
        }

        const completion = await this.client.chat.completions.create(requestOptions);
        return completion.choices?.[0]?.message?.content || '';
    }

    async chatStream(messages, options = {}) {
        options.stream = true;
        const stream = await this.chat(messages, options);
        return this.convertStream(stream);
    }

    async* convertStream(stream) {
        for await (const chunk of stream) {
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
    }

    isInitialized() {
        return this.client !== null;
    }
}

module.exports = new ZhipuHandler();
