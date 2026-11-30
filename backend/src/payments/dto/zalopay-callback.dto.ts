import { IsInt, IsString, MaxLength } from 'class-validator';

export class ZaloPayCallbackDto {
  @IsString()
  @MaxLength(10000)
  data: string;

  @IsString()
  @MaxLength(128)
  mac: string;

  @IsInt()
  type: number;
}

export class ZaloPayReturnDto {
  @IsString() appid: string;
  @IsString() apptransid: string;
  @IsString() pmcid: string;
  @IsString() bankcode: string;
  @IsString() amount: string;
  @IsString() discountamount: string;
  @IsString() status: string;
  @IsString() checksum: string;
}
