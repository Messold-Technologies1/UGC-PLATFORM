import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';
import { PortfolioActingCreatorDto } from './portfolio-acting-creator.dto';

/**
 * The creator's arrangement, as a plain ordered list of video ids.
 *
 * Positions are not sent: the client would have to guess them for any video it
 * cannot see (a tile added in another tab, a Brand Collab published between the
 * read and the drag), and two clients racing on explicit numbers can interleave
 * into an order neither of them chose. The server numbers the list it is given
 * 0..n-1 instead, so whichever request lands last wins outright.
 */
export class ReorderPortfolioVideosDto extends PortfolioActingCreatorDto {
  @ApiProperty({
    type: [String],
    description:
      'Video ids in the order they should appear, first tile first. May be a ' +
      'subset of the portfolio — anything left out keeps its relative order ' +
      'behind the ids listed here.',
    example: [
      'a505e890-eb10-48b4-920e-4a1c24f0b1f8',
      '0f7c4e5d-2b31-4a6e-9f2c-7d1e8a3b5c40',
    ],
  })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  videoIds!: string[];
}
