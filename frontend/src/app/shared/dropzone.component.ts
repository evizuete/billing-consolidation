import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

@Component({
  selector: 'app-dropzone',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (filename(); as f) {
      <div class="row gap-3"
           style="padding:12px 14px; background:var(--emerald-50); border:1px solid var(--emerald-300); border-radius:var(--radius-lg);">
        <span class="material-icons" style="color:var(--emerald-700)">picture_as_pdf</span>
        <div class="col" style="flex:1; gap:2px;">
          <span style="font-size:13px; font-weight:500">{{ f }}</span>
          <span class="muted" style="font-size:11px">1,8 MB · subido hace 12 s</span>
        </div>
        <button class="btn btn-ghost btn-sm" type="button" (click)="replace.emit()">Sustituir</button>
      </div>
    } @else {
      <div class="dropzone" (click)="upload.emit()">
        <span class="material-icons">cloud_upload</span>
        <div style="font-size:14px; font-weight:500; margin-top:6px">{{ hint() }}</div>
        <div class="muted" style="font-size:12px; margin-top:4px">PDF, XLSX, CSV · máx. 25 MB</div>
      </div>
    }
  `
})
export class DropzoneComponent {
  readonly filename = input<string | null | undefined>();
  readonly hint = input<string>('Arrastra el PDF o haz clic para subir');
  readonly upload = output<void>();
  readonly replace = output<void>();
}
