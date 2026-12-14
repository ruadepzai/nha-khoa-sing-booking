import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from './database/database.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @ApiOperation({ summary: 'Kiểm tra tình trạng sống của Backend & kết nối PostgreSQL' })
  async check() {
    await this.db.query('SELECT 1');
    return {
      status: 'ok',
      service: 'nha-khoa-sing-backend',
      database: this.db.mode,
      timestamp: new Date().toISOString(),
    };
  }
}
