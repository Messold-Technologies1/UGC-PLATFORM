import { ApiProperty } from '@nestjs/swagger';
import { AdminOrderListItemDto } from './admin-order-list-item.dto';

export class AdminOrdersListResponseDto {
  @ApiProperty({ type: () => [AdminOrderListItemDto] })
  items!: AdminOrderListItemDto[];

  @ApiProperty({
    description:
      'Total orders matching the status filter (drives pagination of the ' +
      'active tab). When no status filter is given, this is the full count.',
  })
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty({
    description:
      'Count of orders per lifecycle status across the whole result set ' +
      '(ignoring the status filter and pagination), so status-tab badges are ' +
      'always accurate regardless of which page or tab is loaded.',
    example: { ACCEPTED: 3, CREATOR_PAYMENT_DONE: 12, REFUNDED: 1 },
    additionalProperties: { type: 'number' },
  })
  statusCounts!: Record<string, number>;

  @ApiProperty({
    example: 3,
    description:
      'Orders whose promised due date falls on today (IST) with the delivery ' +
      'still owed. Counted over the whole scope, not just this page, so the ' +
      'badge is the stage total however the list is filtered.',
  })
  dueTodayCount!: number;

  @ApiProperty({
    description:
      'Orders in the delivery grace window: today (IST) is after the promised ' +
      'due date and on or before the grace deadline, delivery still owed. ' +
      'Independent of the active status tab and pagination so the Grace ' +
      'Period badge stays accurate.',
    example: 2,
  })
  gracePeriodCount!: number;

  @ApiProperty({
    example: 4,
    description:
      'Orders past their grace deadline with the delivery still owed. ' +
      'Independent of the active status tab so the Overdue badge stays ' +
      'accurate.',
  })
  overdueCount!: number;

  @ApiProperty({
    example: 2,
    description:
      'Orders with an accepted brief waiting on the brand to ship the ' +
      'physical product. Independent of the active status tab so the badge ' +
      'stays accurate.',
  })
  awaitingProductShipmentCount!: number;

  @ApiProperty({
    description:
      'CANCELLED_CREDITED orders the brand ended (cancelledOnBehalfOf = ' +
      'BRAND). Scoped to that one status, because it is the badge for a ' +
      'sub-tab of the Cancelled (Credited) stage. Independent of the active ' +
      'tab and pagination.',
    example: 16,
  })
  cancelledByBrandCount!: number;

  @ApiProperty({
    description:
      'CANCELLED_CREDITED orders the creator ended by rejecting the brief ' +
      '(cancelledOnBehalfOf = CREATOR). Scoped to that one status, as the ' +
      'badge for a sub-tab of the Cancelled (Credited) stage.',
    example: 8,
  })
  cancelledByCreatorCount!: number;

  @ApiProperty({
    description:
      'CANCELLED_CREDITED orders an admin ended by resolving a dispute in ' +
      "the brand's favour: no attributed side, and a dispute resolved " +
      'RESOLVED_REFUNDED. Scoped to that one status, as the badge for a ' +
      'sub-tab of the Cancelled (Credited) stage. The three are disjoint, ' +
      'but need not sum to the stage total — an order ended with no side ' +
      'and no resolved dispute counts in none of them.',
    example: 3,
  })
  cancelledViaDisputeCount!: number;
}
