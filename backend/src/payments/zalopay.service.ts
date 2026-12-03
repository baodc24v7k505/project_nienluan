import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  ZaloPayCallbackDto,
  ZaloPayReturnDto,
} from './dto/zalopay-callback.dto';

type ZaloPayConfig = {
  appId: number;
  key1: string;
  key2: string;
  createUrl: string;
  queryUrl: string;
  callbackUrl: string;
  redirectUrl: string;
};

type ZaloPayCreateResponse = {
  return_code: number;
  return_message?: string;
  order_url?: string;
  zp_trans_token?: string;
};

type ZaloPayQueryResponse = {
  return_code: number;
  return_message?: string;
  amount?: number;
  zp_trans_id?: number;
};

@Injectable()
export class ZaloPayService {
  private readonly logger = new Logger(ZaloPayService.name);

  constructor(private readonly configService: ConfigService) {}

  private get config(): ZaloPayConfig {
    const appId = Number(this.configService.get<string>('ZALOPAY_APP_ID'));
    return {
      appId,
      key1: this.configService.get<string>('ZALOPAY_KEY1')?.trim() ?? '',
      key2: this.configService.get<string>('ZALOPAY_KEY2')?.trim() ?? '',
      createUrl:
        this.configService.get<string>('ZALOPAY_CREATE_URL')?.trim() ||
        'https://sb-openapi.zalopay.vn/v2/create',
      queryUrl:
        this.configService.get<string>('ZALOPAY_QUERY_URL')?.trim() ||
        'https://sb-openapi.zalopay.vn/v2/query',
      callbackUrl:
        this.configService.get<string>('ZALOPAY_CALLBACK_URL')?.trim() ?? '',
      redirectUrl:
        this.configService.get<string>('ZALOPAY_REDIRECT_URL')?.trim() ?? '',
    };
  }

  private hmac(data: string, key: string) {
    return createHmac('sha256', key).update(data).digest('hex');
  }

  async createPayment(input: {
    orderId: string;
    customerId: string;
    providerOrderId: string;
    amount: number;
    createdAt: Date;
    description?: string;
  }) {
    const cfg = this.config;
    if (
      !Number.isSafeInteger(cfg.appId) ||
      cfg.appId <= 0 ||
      !cfg.key1 ||
      !cfg.key2 ||
      !cfg.redirectUrl
    ) {
      throw new ServiceUnavailableException({
        code: 'ZALOPAY_NOT_CONFIGURED',
        message:
          'Thanh toán ZaloPay sandbox chưa được cấu hình đủ App ID, khóa và URL callback.',
      });
    }
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Số tiền thanh toán không hợp lệ.');
    }
    const appTransId = input.providerOrderId;
    const appUser = input.customerId.slice(0, 50) || 'ecom-tieuluan';
    const appTime = input.createdAt.getTime();
    const item = '[]';
    const embedData = JSON.stringify({ redirecturl: cfg.redirectUrl });
    const amount = input.amount;
    const macInput = `${cfg.appId}|${appTransId}|${appUser}|${amount}|${appTime}|${embedData}|${item}`;
    const body: Record<string, unknown> = {
      app_id: cfg.appId,
      app_user: appUser,
      app_trans_id: appTransId,
      app_time: appTime,
      expire_duration_seconds: 1800,
      amount,
      description: (input.description ?? `Thanh toan don ${input.orderId}`).slice(0, 256),
      item,
      embed_data: embedData,
      bank_code: '',
      mac: this.hmac(macInput, cfg.key1),
    };
    if (cfg.callbackUrl) body.callback_url = cfg.callbackUrl;

    let response: Response;
    let payload: unknown;
    try {
      response = await fetch(cfg.createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
        redirect: 'error',
      });
      payload = await response.json().catch(() => null);
    } catch (error: unknown) {
      const timeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      const code = timeout ? 'ZALOPAY_TIMEOUT' : 'ZALOPAY_UNREACHABLE';
      this.logger.warn(`${code} orderId=${input.orderId}`);
      throw new ServiceUnavailableException({
        code,
        message: timeout
          ? 'Chưa nhận được phản hồi từ ZaloPay. Đơn chưa được xác nhận thanh toán; vui lòng thử lại.'
          : 'Không kết nối được ZaloPay sandbox. Đơn chưa được xác nhận thanh toán.',
      });
    }

    const result = this.readCreateResponse(payload);
    if (
      !response.ok ||
      !result ||
      result.return_code !== 1 ||
      !result.order_url
    ) {
      const providerCode = result?.return_code;
      this.logger.warn(
        `ZALOPAY_CREATE_REJECTED status=${response.status} returnCode=${providerCode ?? 'invalid'} orderId=${input.orderId}`,
      );
      throw new ServiceUnavailableException({
        code: 'ZALOPAY_CREATE_REJECTED',
        message:
          'ZaloPay sandbox chưa tạo được liên kết thanh toán. Hãy kiểm tra cấu hình sandbox rồi thử lại.',
      });
    }
    return { payUrl: result.order_url };
  }

  private readCreateResponse(value: unknown): ZaloPayCreateResponse | null {
    if (!value || typeof value !== 'object' || !('return_code' in value))
      return null;
    const obj = value as Record<string, unknown>;
    const code = Number(obj.return_code);
    if (!Number.isInteger(code)) return null;
    const orderUrl = typeof obj.order_url === 'string' ? obj.order_url : '';
    if (code === 1) {
      try {
        const url = new URL(orderUrl);
        if (url.protocol !== 'https:' || !url.hostname.endsWith('zalopay.vn'))
          return null;
      } catch {
        return null;
      }
    }
    return {
      return_code: code,
      return_message:
        typeof obj.return_message === 'string' ? obj.return_message : undefined,
      order_url: orderUrl || undefined,
      zp_trans_token:
        typeof obj.zp_trans_token === 'string' ? obj.zp_trans_token : undefined,
    };
  }

  verifyCallback(dto: ZaloPayCallbackDto): Record<string, unknown> | null {
    const cfg = this.config;
    if (!cfg.key2 || !dto.data || !/^[a-f\d]{64}$/i.test(dto.mac)) return null;
    const expected = this.hmac(dto.data, cfg.key2);
    if (!this.constantTimeEqual(expected, dto.mac)) return null;
    try {
      const parsed: unknown = JSON.parse(dto.data);
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  verifyRedirect(dto: ZaloPayReturnDto) {
    const cfg = this.config;
    if (Number(dto.appid) !== cfg.appId) return false;
    if (!cfg.key2 || !/^[a-f\d]{64}$/i.test(dto.checksum)) return false;
    const raw = `${dto.appid}|${dto.apptransid}|${dto.pmcid}|${dto.bankcode}|${dto.amount}|${dto.discountamount}|${dto.status}`;
    return this.constantTimeEqual(this.hmac(raw, cfg.key2), dto.checksum);
  }

  isExpectedAppId(value: number) {
    return Number.isSafeInteger(value) && value === this.config.appId;
  }

  private constantTimeEqual(expected: string, actual: string) {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(actual, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async queryOrder(appTransId: string): Promise<ZaloPayQueryResponse> {
    const cfg = this.config;
    if (!cfg.appId || !cfg.key1)
      throw new ServiceUnavailableException({
        code: 'ZALOPAY_NOT_CONFIGURED',
        message: 'ZaloPay sandbox chưa được cấu hình.',
      });
    const body = {
      app_id: cfg.appId,
      app_trans_id: appTransId,
      mac: this.hmac(`${cfg.appId}|${appTransId}|${cfg.key1}`, cfg.key1),
    };
    try {
      const response = await fetch(cfg.queryUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
      const value: unknown = await response.json().catch(() => null);
      if (!response.ok || !value || typeof value !== 'object')
        throw new Error();
      const obj = value as Record<string, unknown>;
      const code = Number(obj.return_code);
      if (!Number.isInteger(code)) throw new Error();
      return {
        return_code: code,
        return_message:
          typeof obj.return_message === 'string'
            ? obj.return_message
            : undefined,
        amount: Number.isSafeInteger(Number(obj.amount))
          ? Number(obj.amount)
          : undefined,
      zp_trans_id:
        Number.isSafeInteger(Number(obj.zp_trans_id)) &&
        Number(obj.zp_trans_id) > 0
          ? Number(obj.zp_trans_id)
          : undefined,
      };
    } catch {
      throw new ServiceUnavailableException({
        code: 'ZALOPAY_QUERY_FAILED',
        message: 'Chưa truy vấn được trạng thái thanh toán từ ZaloPay.',
      });
    }
  }
}
