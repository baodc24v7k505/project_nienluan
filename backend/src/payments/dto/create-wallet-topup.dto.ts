import { IsInt, Max, Min } from 'class-validator';

export class CreateWalletTopUpDto {
  @IsInt()
  @Min(10000)
  @Max(50000000)
  amount: number;
}
