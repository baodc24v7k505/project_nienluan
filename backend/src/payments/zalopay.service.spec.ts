import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { ZaloPayService } from './zalopay.service';

describe('ZaloPay sandbox integration', () => {
  const config = {
    ZALOPAY_APP_ID: '1234',
    ZALOPAY_KEY1: 'sandbox-key-one',
    ZALOPAY_KEY2: 'sandbox-key-two',
    ZALOPAY_CREATE_URL: 'https://sb-openapi.zalopay.vn/v2/create',
    ZALOPAY_QUERY_URL: 'https://sb-openapi.zalopay.vn/v2/query',
    ZALOPAY_CALLBACK_URL: 'https://api.example/api/payments/zalopay/callback',
    ZALOPAY_REDIRECT_URL: 'https://shop.example/payment/zalopay/return',
  };
  let service: ZaloPayService;
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    service = new ZaloPayService(new ConfigService(config));
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => fetchMock.mockRestore());

  it('creates a sandbox order with the documented key1 HMAC and returns a ZaloPay URL', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          return_code: 1,
          order_url: 'https://qcgateway.zalopay.vn/pay/demo',
        }),
        { status: 200 },
      ),
    );
    const createdAt = new Date('2026-11-30T10:00:00.000Z');

    const result = await service.createPayment({
      orderId: 'order-1',
      customerId: 'customer-1',
      providerOrderId: '261130_0123456789abcdef0123456789abcdef',
      amount: 50000,
      createdAt,
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string) as {
      app_trans_id: string;
      app_user: string;
      amount: number;
      app_time: number;
      embed_data: string;
      item: string;
      mac: string;
    };
    const macInput = `${config.ZALOPAY_APP_ID}|${body.app_trans_id}|${body.app_user}|${body.amount}|${body.app_time}|${body.embed_data}|${body.item}`;
    const expectedMac = createHmac('sha256', config.ZALOPAY_KEY1)
      .update(macInput)
      .digest('hex');
    expect(body.mac).toBe(expectedMac);
    expect(body.app_time).toBe(createdAt.getTime());
    expect(result.payUrl).toBe('https://qcgateway.zalopay.vn/pay/demo');
  });

  it('accepts valid Key2 callback data and rejects tampering', () => {
    const data = JSON.stringify({
      app_id: 1234,
      app_trans_id: '261130_order',
      amount: 50000,
    });
    const mac = createHmac('sha256', config.ZALOPAY_KEY2)
      .update(data)
      .digest('hex');
    expect(service.verifyCallback({ data, mac, type: 1 })).toMatchObject({
      app_id: 1234,
    });
    expect(
      service.verifyCallback({ data: `${data} `, mac, type: 1 }),
    ).toBeNull();
  });

  it('supports local sandbox redirects when no public callback URL is configured', async () => {
    service = new ZaloPayService(
      new ConfigService({ ...config, ZALOPAY_CALLBACK_URL: '' }),
    );
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          return_code: 1,
          order_url: 'https://qcgateway.zalopay.vn/pay/demo',
        }),
        { status: 200 },
      ),
    );

    await service.createPayment({
      orderId: 'order-local',
      customerId: 'customer-local',
      providerOrderId: '261130_local_order',
      amount: 50000,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    expect(body.callback_url).toBeUndefined();
  });

  it('verifies the signed redirect and refuses a mismatched App ID', () => {
    const values = {
      appid: '1234',
      apptransid: '261130_order',
      pmcid: '38',
      bankcode: '',
      amount: '50000',
      discountamount: '0',
      status: '1',
    };
    const raw = `${values.appid}|${values.apptransid}|${values.pmcid}|${values.bankcode}|${values.amount}|${values.discountamount}|${values.status}`;
    const checksum = createHmac('sha256', config.ZALOPAY_KEY2)
      .update(raw)
      .digest('hex');
    expect(service.verifyRedirect({ ...values, checksum })).toBe(true);
    expect(service.verifyRedirect({ ...values, appid: '9999', checksum })).toBe(
      false,
    );
  });
});
