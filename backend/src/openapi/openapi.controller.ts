import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { buildOpenApiDocument } from './openapi.registry';

@Controller('openapi.json')
@UseGuards(SessionAuthGuard)
export class OpenApiController {
  @Get()
  getDocument(@CurrentUser() user: AuthenticatedUser) {
    if (process.env.OPENAPI_ENABLED !== 'true') {
      throw new NotFoundException('Not found');
    }
    if (!user?.roles?.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('SUPER_ADMIN role required');
    }
    return buildOpenApiDocument();
  }
}
