import { Module } from '@nestjs/common';
import { PythonPipeline } from './python.pipeline';


@Module({
  providers: [
    PythonPipeline,
  ],
  exports: [
    PythonPipeline,
  ],
})
export class PipelineModule {} 