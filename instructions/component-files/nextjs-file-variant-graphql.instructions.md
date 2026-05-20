
# Next.js Variant File — GraphQL Patterns

**Load only when** the component uses a GraphQL data model (resolver is `""` / empty). For Layout Service components, this file is not needed.

## GraphQL Fields Data Structure Validation

Field values are accessed via `.jsonValue.value` property. For example: `fields.data.datasource.title.jsonValue.value`. This also supports external fields via `fields.data.externalFields`.

### Example : Individual Field Validation for GraphQL
```typescript
{fields.data.datasource.image?.jsonValue?.value?.src && (
  <img 
    src={fields.data.datasource.image.jsonValue.value.src} 
    alt={fields.data.datasource.image.jsonValue.value.alt || ''} 
  />
)}
```

## GraphQL Variant Composition

### Example : GraphQL Variant
```typescript
import React from 'react';
import { Text, RichText } from '@sitecore-content-sdk/nextjs';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { MyComponentProps } from './MyComponent.props';
import { ButtonBase } from '@/components/vxa/button/VXAButton';
import { ImageWrapper } from '@/components/vxa/image/ImageWrapper';
import { cn } from '@/lib/utils';

const MyComponent: React.FC<MyComponentProps> = (props) => {
  const { fields, params, isPageEditing = false } = props;
  const datasource = fields?.data?.datasource;
  
  // Early validation of required fields
  if (!fields) {
    return <NoDataFallback componentName="MyComponent" isPageEditing={isPageEditing} />;
  }
  
  // For GraphQL fields, we need to create compatible field objects for Content SDK components
  const titleField = datasource.title.jsonValue;
  const descriptionField = datasource.description?.jsonValue;
  const imageField = datasource.image?.jsonValue;
  const linkField = datasource.link?.jsonValue;
  
  // Optional: Get external fields if needed
  const pageTitle = fields?.data?.externalFields?.pageTitle?.jsonValue;
  
  return (
    <section className={cn("@container w-full", params?.styles)} data-component="MyComponent">
      {/* Required fields don't need conditional checks */}
      <Text field={titleField} className="text-2xl font-bold mb-4" />
      
      {/* Conditional rendering for optional fields */}
      {(!!descriptionField?.value || isPageEditing) && (
        <Text field={descriptionField} className="mb-6" />
      )}
      
      {(!!imageField?.value?.src || isPageEditing) && (
        <ImageWrapper 
          field={imageField}
          className="w-full h-auto object-cover rounded-lg shadow-md"
        />
      )}
      
      {!!linkField?.value?.href || isPageEditing && (
        <ButtonBase buttonLink={linkField} />
      )}
      
      {/* External fields */}
      {!!pageTitle?.value && (
        <small>From page: <Text field={pageTitle} /></small>
      )}
    </section>
  );
};
```
