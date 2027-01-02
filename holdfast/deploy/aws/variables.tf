variable "name" {
  type    = string
  default = "holdfast"
}
variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "image" {
  type        = string
  description = "Container image, pinned by digest."
  validation {
    condition     = strcontains(var.image, "@sha256:")
    error_message = "Pin the image by digest, so a deploy can't change without a plan."
  }
}
variable "services_url" {
  type        = string
  description = "Address of the order, payment and mail services."
}
variable "certificate_arn" { type = string }
variable "api_keys_secret_arn" {
  type        = string
  description = "Secrets Manager secret holding API_KEYS."
}
variable "allowed_cidrs" {
  type        = list(string)
  description = "Networks that may reach the API."
}
variable "alarm_topic_arns" {
  type    = list(string)
  default = []
}
variable "db_instance_class" {
  type    = string
  default = "db.t4g.small"
}
variable "db_password_version" {
  type        = number
  default     = 1
  description = "Add 1 to change the database password."
}
variable "max_workers" {
  type    = number
  default = 12
}
output "address" { value = aws_lb.this.dns_name }
output "migrate" {
  description = "Task definition to run once before each deploy."
  value       = aws_ecs_task_definition.this["migrate"].arn
}
