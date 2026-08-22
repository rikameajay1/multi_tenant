{{/* Common name for the release resources */}}
{{- define "tenant-website.name" -}}
{{- printf "%s-web" .Values.tenant | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Standard labels applied to every object */}}
{{- define "tenant-website.labels" -}}
app.kubernetes.io/name: {{ include "tenant-website.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
tenant: {{ .Values.tenant }}
{{- end -}}

{{/* Selector labels (immutable subset) */}}
{{- define "tenant-website.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tenant-website.name" . }}
tenant: {{ .Values.tenant }}
{{- end -}}

{{/* Resolve the ingress host: explicit override or <tenant>.<domainSuffix> */}}
{{- define "tenant-website.host" -}}
{{- if .Values.ingress.host -}}
{{- .Values.ingress.host -}}
{{- else -}}
{{- printf "%s.%s" .Values.tenant .Values.ingress.domainSuffix -}}
{{- end -}}
{{- end -}}
