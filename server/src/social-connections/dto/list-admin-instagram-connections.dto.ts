import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/** `?flag=false` arrives as the string "false", which is truthy unaided. */
const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

export class ListAdminInstagramConnectionsQueryDto {
  @ApiPropertyOptional({
    default: true,
    description:
      'Only connections that are not ACTIVE. Pass false to list every ' +
      'creator with an Instagram connection.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  problemsOnly?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'Also include complete or listed creators with no Instagram row at ' +
      'all. Off by default: on a profile-first signup most creators without ' +
      'one are simply mid-onboarding, not broken.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeNeverConnected?: boolean;

  @ApiPropertyOptional({ description: 'Name, email or Instagram handle.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 100, minimum: 1, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
