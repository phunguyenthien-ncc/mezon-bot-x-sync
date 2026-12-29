import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

export type SummarizePlatform = 'x' | 'threads' | 'facebook';

export interface SummarizePostInput {
  sourceText: string;
  platform?: SummarizePlatform;
  previousSummary?: string;
  feedback?: string;
}

export interface SummarizePostResult {
  summary: string;
  model: string;
  platform: SummarizePlatform;
}

interface PlatformPromptProfile {
  label: string;
  role: string;
  guidelines: string[];
  defaultInstruction: string;
}

const PLATFORM_PROMPTS: Record<SummarizePlatform, PlatformPromptProfile> = {
  x: {
    label: 'X (Twitter)',
    role: 'Bạn là chuyên gia biên tập nội dung đăng lên mạng xã hội X (Twitter).',
    guidelines: [
      '- Độ dài tối ưu dưới 260 ký tự và tuyệt đối không vượt 280 ký tự (trừ khi người dùng yêu cầu cụ thể khác trong feedback).',
      '- Câu mở đầu sắc gọn, đi thẳng vào điểm nổi bật, dễ quét nhanh trên timeline.',
    ],
    defaultInstruction:
      'Hãy tóm tắt nội dung sau thành một bài đăng X (Twitter) súc tích, cuốn hút (≤ 280 ký tự):',
  },
  threads: {
    label: 'Threads',
    role: 'Bạn là chuyên gia biên tập nội dung đăng lên mạng xã hội Threads.',
    guidelines: [
      '- Độ dài tối ưu khoảng 260–460 ký tự và tuyệt đối không vượt 500 ký tự (trừ khi người dùng yêu cầu cụ thể khác trong feedback).',
      '- Giọng văn tự nhiên, gần gũi như đang chia sẻ chuyện thật với cộng đồng; có thể kết bằng 1 câu hỏi mở nhẹ để gợi bình luận.',
    ],
    defaultInstruction:
      'Hãy viết lại nội dung sau thành một bài đăng Threads tự nhiên, gần gũi và dễ gợi thảo luận (≤ 500 ký tự):',
  },
  facebook: {
    label: 'Facebook Page',
    role: 'Bạn là chuyên gia biên tập nội dung cho Facebook Page cộng đồng/doanh nghiệp.',
    guidelines: [
      '- Độ dài linh hoạt khoảng 350–900 ký tự, không cần ép ngắn dưới 280 ký tự; giữ đầy đủ các ý chính và chi tiết giá trị.',
      '- Có dòng mở đầu (hook) thu hút, chia đoạn ngắn hoặc gạch đầu dòng dễ đọc, kết bằng lời kêu gọi tương tác (CTA) tự nhiên.',
    ],
    defaultInstruction:
      'Hãy biên tập nội dung sau thành một bài đăng Facebook Page mạch lạc, đầy đủ thông tin và thu hút tương tác:',
  },
};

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

    const platform: SummarizePlatform = input.platform ?? 'x';
    const profile = PLATFORM_PROMPTS[platform];
    const previousSummary = input.previousSummary?.trim();
    const feedback = input.feedback?.trim();

    const systemPrompt = [
      profile.role,
      `Nhiệm vụ: biên tập bài viết từ Mezon thành một bài đăng ${profile.label} hấp dẫn, giữ đúng ý chính và thông tin quan trọng.`,
      'Yêu cầu bắt buộc:',
      ...profile.guidelines,
      '- Giữ nguyên ngôn ngữ của bài gốc (trừ khi người dùng yêu cầu dịch trong feedback).',
      '- Chỉ trả về DUY NHẤT nội dung bài đăng hoàn chỉnh, không thêm lời chào, không thêm tiền tố như "Bản tóm tắt:" hay dấu ngoặc kép bao ngoài.',
    ].join('\n');

    const userPrompt = feedback
      ? [
          'Nội dung bài gốc từ Mezon:',
          `"""\n${sourceText}\n"""`,
          ...(previousSummary
            ? [`\nBản nháp ${profile.label} trước đó:`, `"""\n${previousSummary}\n"""`]
            : []),
          '\nYêu cầu chỉnh sửa (feedback) từ người dùng:',
          `"""\n${feedback}\n"""`,
          `\nHãy viết lại bài đăng ${profile.label} mới đáp ứng chính xác yêu cầu feedback trên.`,
        ].join('\n')
      : [
          profile.defaultInstruction,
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
        platform,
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
