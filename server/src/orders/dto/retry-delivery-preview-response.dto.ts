import { ApiProperty } from '@nestjs/swagger';

export class RetryDeliveryPreviewResponseDto {
  @ApiProperty({
    example: true,
    description:
      'True when the delivery was re-armed and queued. A delivery that was ' +
      'not retryable (already ready, or currently owned by a worker) is ' +
      'rejected with 400 rather than reported here as false.',
  })
  retried!: boolean;
}
