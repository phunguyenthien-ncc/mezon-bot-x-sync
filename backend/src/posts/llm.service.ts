import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

export interface SummarizePostInput {
  sourceText: string;
  previousSummary?: string;
  feedback?: string;
}

export interface SummarizePostResult {
  summary: string;
  model: string;
}

interface OpenAiChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

const LLM_TIMEOUT_MS = 30_000;

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async summarizePost(input: SummarizePostInput): Promise<SummarizePostResult> {
    const llm = this.config.llm;
    if (!llm) {
      throw new ServiceUnavailableException(
        'Chưa cấu hình AI MezonLLM. Hãy thiết lập MEZON_LLM_BASE_URL, MEZON_LLM_API_KEY và MEZON_LLM_MODEL trong backend/.env rồi khởi động lại backend.',
      );
    }

    const sourceText = input.sourceText.trim();
    if (!sourceText) {
      throw new BadRequestException('Nội dung bài viết trống, không thể tóm tắt.');
    }

    const previousSummary = input.previousSummary?.trim();
    const feedback = input.feedback?.trim();

    const systemPrompt = [
      'Bạn là chuyên gia biên tập nội dung đăng lên mạng xã hội X (Twitter).',
      'Nhiệm vụ: tóm tắt bài viết từ Mezon thành một bài đăng X súc tích, hấp dẫn, giữ đúng ý chính và thông tin quan trọng.',
      'Yêu cầu bắt buộc:',
      '- Độ dài tối ưu dưới 280 ký tự (trừ khi người dùng yêu cầu cụ thể khác trong feedback).',
      '- Giữ nguyên ngôn ngữ của bài gốc (trừ khi người dùng yêu cầu dịch trong feedback).',
      '- Chỉ trả về DUY NHẤT nội dung bài đăng hoàn chỉnh, không thêm lời chào, không thêm tiền tố như "Bản tóm tắt:" hay dấu ngoặc kép bao ngoài.',
    ].join('\n');

    const userPrompt = feedback
      ? [
          'Nội dung bài gốc từ Mezon:',
          `"""\n${sourceText}\n"""`,
          ...(previousSummary
            ? ['\nBản tóm tắt trước đó:', `"""\n${previousSummary}\n"""`]
            : []),
          '\nYêu cầu chỉnh sửa (feedback) từ người dùng:',
          `"""\n${feedback}\n"""`,
          '\nHãy viết lại bản tóm tắt mới đáp ứng chính xác yêu cầu feedback trên.',
        ].join('\n')
      : [
          'Hãy tóm tắt nội dung sau thành một bài đăng X súc tích (≤ 280 ký tự):',
          `"""\n${sourceText}\n"""`,
        ].join('\n');

    const endpoint = `${llm.baseUrl}/v1/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${llm.apiKey}`,
        },
        body: JSON.stringify({
          model: llm.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.5,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as OpenAiChatCompletionResponse;

      if (!response.ok) {
        const upstreamMsg = payload.error?.message || `HTTP ${response.status}`;
        this.logger.error(`MezonLLM request failed (${response.status}): ${upstreamMsg}`);
        throw new BadGatewayException(`MezonLLM trả về lỗi: ${upstreamMsg}`);
      }

      const rawSummary = payload.choices?.[0]?.message?.content?.trim() ?? '';
      if (!rawSummary) {
        throw new BadGatewayException('MezonLLM không trả về nội dung tóm tắt.');
      }

      return {
        summary: rawSummary,
        model: llm.model,
      };
    } catch (error) {
      if (
        error instanceof ServiceUnavailableException ||
        error instanceof BadRequestException ||
        error instanceof BadGatewayException
      ) {
        throw error;
      }
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'MezonLLM phản hồi quá thời gian chờ (30s).'
          : error instanceof Error
            ? error.message
            : 'Không kết nối được tới MezonLLM.';
      this.logger.error(`MezonLLM call failed: ${message}`);
      throw new BadGatewayException(`Không thể gọi MezonLLM: ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
