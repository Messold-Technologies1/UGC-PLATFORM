import { ApiProperty } from '@nestjs/swagger';

/**
 * One UTM-tagged cohort of orders: every order that was placed carrying this
 * exact (source, medium, campaign) combination, counted and totalled.
 *
 * The three tags come from the links we embed in notification emails and
 * WhatsApp messages (utm_medium = email / whatsapp / push) and from any UTM a
 * brand arrived with on the landing page, captured at checkout. A null tag is
 * reported as the empty string so the row still groups — an order tagged only
 * with a source still lands in one bucket rather than vanishing.
 */
export class AttributionSummaryRowDto {
  @ApiProperty({
    example: 'notification',
    description: 'utm_source carried by the orders in this cohort.',
  })
  source!: string;

  @ApiProperty({
    example: 'whatsapp',
    description: 'utm_medium (email / whatsapp / push, or a landing-page value).',
  })
  medium!: string;

  @ApiProperty({
    example: 'order-content-delivered-for-brand',
    description: 'utm_campaign (usually the notification event key).',
  })
  campaign!: string;

  @ApiProperty({
    example: 12,
    description: 'Number of orders placed carrying this exact UTM combination.',
  })
  orders!: number;

  @ApiProperty({
    example: 45000,
    description:
      'Summed net order value for this cohort, in the minor unit (paise). ' +
      'Mirrors expectedAmountPaise, so divide by 100 for rupees.',
  })
  valuePaise!: number;
}

/**
 * The admin attribution report: how many orders — and how much value — each
 * UTM cohort drove over the selected window, plus the window's denominators so
 * the attributed share is legible.
 */
export class AdminAttributionSummaryDto {
  @ApiProperty({
    example: 30,
    description:
      'Size of the window in days (orders placed in the last N days). ' +
      'Null means all time.',
    nullable: true,
  })
  windowDays!: number | null;

  @ApiProperty({
    example: 420,
    description: 'Total orders placed in the window, tagged or not.',
  })
  totalOrders!: number;

  @ApiProperty({
    example: 64,
    description: 'Orders in the window that carried a utm_source.',
  })
  attributedOrders!: number;

  @ApiProperty({
    example: 192000,
    description:
      'Summed net value of the attributed orders, in paise (divide by 100).',
  })
  attributedValuePaise!: number;

  @ApiProperty({
    type: [AttributionSummaryRowDto],
    description: 'Per-UTM cohorts, most orders first.',
  })
  rows!: AttributionSummaryRowDto[];
}
